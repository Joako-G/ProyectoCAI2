import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/database/importer.js';
import { createPaymentsImporter } from '../../src/database/importers/payments.importer.js';
import { createRentalsImporter } from '../../src/database/importers/rentals.importer.js';
import { createTrialClassesImporter } from '../../src/database/importers/trial-classes.importer.js';
import { createPgRentalRepository } from '../../src/modules/rentals/pg-rental.repository.js';
import type { RentalData } from '../../src/modules/rentals/rental.types.js';
import { payment } from '../payments/payment.contract.js';
import { agreement, charge, space, tenant } from '../rentals/rental.contract.js';
import { trialClass } from '../trialclasses/trial-class.contract.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'rentals-import-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const counter = async () => (await db.pool.query<{ last_number: number }>('SELECT last_number FROM receipt_counter')).rows[0]!.last_number;
const file = () => join(dir, 'rentals.json');
const write = (value: unknown, name = 'rentals.json') => writeFile(join(dir, name), JSON.stringify(value));
const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [createRentalsImporter(file())], options);
const stored = () => createPgRentalRepository(db.pool).read();
const empty: RentalData = { spaces: [], tenants: [], agreements: [], charges: [] };
const annulment = { reason: 'Mistake', by: 'user-head', at: '2026-10-06T10:00:00.000Z' };

const full = (): RentalData => ({
  spaces: [space({ id: 's2', name: 'Quincho', active: false }), space()],
  tenants: [tenant({ contact: '351', taxId: '20123456789' }), tenant({ id: 't2', name: 'Kiosco' })],
  agreements: [agreement(), agreement({ id: 'a2', tenantId: 't2', active: false })],
  charges: [charge({ receiptNumber: 4, agreementId: 'a1', annulment }), charge({ id: 'c2', receiptNumber: 9, requestId: 'request-0002', tenantId: 't2', agreementId: null, method: 'transfer', transferReference: 'REF', transferDate: '2026-10-04' })],
});

describe('rentals importer', () => {
  it('has nothing to import when no file exists', async () => {
    expect(await run()).toEqual([{ store: 'rentals', read: 0, inserted: 0, skipped: 0 }]);
    expect(await counter()).toBe(0);
  });

  it('imports the four collections in file order, keeping receipt numbers, request ids, optional fields and annulments', async () => {
    await write(full());
    expect(await run()).toEqual([{ store: 'rentals', read: 8, inserted: 8, skipped: 0 }]);
    expect(await stored()).toEqual(full());
  });

  it('raises the shared counter to the highest charge receipt number, and never lowers it', async () => {
    await write(full());
    await run();
    expect(await counter()).toBe(9);
    await db.pool.query('UPDATE receipt_counter SET last_number = 50');
    await run();
    expect(await counter()).toBe(50);
  });

  it('is idempotent: a second run inserts nothing', async () => {
    await write(full());
    await run();
    expect(await run()).toEqual([{ store: 'rentals', read: 8, inserted: 0, skipped: 8 }]);
    expect(await stored()).toEqual(full());
  });

  it('fails, writing nothing, when two different charges share a receipt number', async () => {
    const data = full();
    await write({ ...data, charges: [data.charges[0], { ...data.charges[1], receiptNumber: 4 }] });
    await expect(run()).rejects.toThrow(/rentals/);
    expect(await stored()).toEqual(empty);
  });

  it('fails, writing nothing, when two different spaces share a name once case and accents are ignored', async () => {
    await write({ ...empty, spaces: [space(), space({ id: 's2', name: 'SALÓN' })] });
    await expect(run()).rejects.toThrow();
    expect(await stored()).toEqual(empty);
  });

  it('fails, writing nothing, when a tenant has two active agreements for a space', async () => {
    await write({ ...full(), agreements: [agreement(), agreement({ id: 'a2' })] });
    await expect(run()).rejects.toThrow();
    expect(await stored()).toEqual(empty);
  });

  it.each([
    ['an agreement for an unknown tenant', (data: RentalData) => ({ ...data, agreements: [agreement({ tenantId: 'ghost' })] })],
    ['an agreement for an unknown space', (data: RentalData) => ({ ...data, agreements: [agreement({ spaceId: 'ghost' })] })],
    ['a charge for an unknown tenant', (data: RentalData) => ({ ...data, charges: [charge({ tenantId: 'ghost' })] })],
    ['a charge for an unknown space', (data: RentalData) => ({ ...data, charges: [charge({ spaceId: 'ghost' })] })],
    ['a charge for an unknown agreement', (data: RentalData) => ({ ...data, charges: [charge({ agreementId: 'ghost' })] })],
  ])('refuses a file with %s, writing nothing', async (_name, change) => {
    await write(change(full()));
    await expect(run()).rejects.toThrow(/Invalid rentals file.*unknown/);
    expect(await stored()).toEqual(empty);
  });

  it.each([
    ['not an object', []],
    ['a missing collection', { spaces: [], tenants: [], agreements: [] }],
    ['a tax id that is not digits', { ...empty, tenants: [tenant({ taxId: '20-1234' })] }],
    ['an agreement of zero pesos', { ...full(), agreements: [agreement({ monthlyAmount: 0 })] }],
    ['a period that is not a month', { ...full(), charges: [charge({ period: '2026-13' })] }],
    ['a charge date that is not a calendar day', { ...full(), charges: [charge({ date: '2026-02-30' })] }],
    ['a receipt number of zero', { ...full(), charges: [charge({ receiptNumber: 0 })] }],
    ['an unknown method', { ...full(), charges: [{ ...charge(), method: 'bitcoin' }] }],
    ['a half-written annulment', { ...full(), charges: [{ ...charge(), annulment: { reason: 'x' } }] }],
  ])('refuses a file with %s, writing nothing', async (_name, content) => {
    await write(content);
    await expect(run()).rejects.toThrow(/Invalid rentals file/);
    expect(await stored()).toEqual(empty);
  });

  it('writes nothing in a dry run but reports the counts', async () => {
    await write(full());
    expect(await run({ dryRun: true })).toEqual([{ store: 'rentals', read: 8, inserted: 8, skipped: 0 }]);
    expect(await stored()).toEqual(empty);
    expect(await counter()).toBe(0);
  });
});

describe('the receipt stores together', () => {
  it('leaves the counter at the highest receipt number over payments, trial classes and rentals', async () => {
    await write([payment({ receiptNumber: 4 })], 'payments.json');
    await write([trialClass({ receiptNumber: 12 })], 'trial-classes.json');
    await write({ ...full(), charges: [charge({ receiptNumber: 7 })] });
    await runImport(db.pool, [
      createPaymentsImporter({ payments: join(dir, 'payments.json') }),
      createTrialClassesImporter(join(dir, 'trial-classes.json')),
      createRentalsImporter(file()),
    ]);
    expect(await counter()).toBe(12);
  });

  it('counts the rentals even when they are the only receipts', async () => {
    await write({ ...full(), charges: [charge({ receiptNumber: 7 })] });
    await runImport(db.pool, [
      createPaymentsImporter({ payments: join(dir, 'payments.json') }),
      createTrialClassesImporter(join(dir, 'trial-classes.json')),
      createRentalsImporter(file()),
    ]);
    expect(await counter()).toBe(7);
  });
});
