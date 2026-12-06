import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/database/importer.js';
import { createPaymentsImporter } from '../../src/database/importers/payments.importer.js';
import { createPgPaymentRepository } from '../../src/modules/payments/pg-payment.repository.js';
import { payment } from '../payments/payment.contract.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'payments-import-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const counter = async () => (await db.pool.query<{ last_number: number }>('SELECT last_number FROM receipt_counter')).rows[0]!.last_number;

describe('payments importer', () => {
  const importer = () => createPaymentsImporter({
    payments: join(dir, 'payments.json'),
    trialClasses: join(dir, 'trial-classes.json'),
    rentals: join(dir, 'rentals.json'),
  });
  const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [importer()], options);
  const write = (name: string, value: unknown) => writeFile(join(dir, name), JSON.stringify(value));
  const annulment = { reason: 'Mistake', annulledBy: 'user-head', annulledAt: '2026-10-06T10:00:00.000Z' };

  it('has nothing to import when no file exists, and leaves the counter at zero', async () => {
    expect(await run()).toEqual([{ store: 'payments', read: 0, inserted: 0, skipped: 0 }]);
    expect(await counter()).toBe(0);
  });

  it('imports payments in file order keeping receipt numbers, request ids and annulments', async () => {
    const first = payment({ id: 'pay-a', receiptNumber: 4, requestId: 'request-0001', annulment });
    const second = payment({ id: 'pay-b', receiptNumber: 9, registration: { enrollmentDate: '2026-10-05' } });
    await write('payments.json', [first, second]);
    expect(await run()).toEqual([{ store: 'payments', read: 2, inserted: 2, skipped: 0 }]);
    expect(await createPgPaymentRepository(db.pool).list()).toEqual([first, second]);
  });

  it('raises the counter to the highest receipt number over payments, trial classes and rentals', async () => {
    await write('payments.json', [payment({ receiptNumber: 4 })]);
    await write('trial-classes.json', [{ receiptNumber: 11 }, { receiptNumber: 2 }]);
    await write('rentals.json', { spaces: [], tenants: [], agreements: [], charges: [{ receiptNumber: 7 }] });
    await run();
    expect(await counter()).toBe(11);
  });

  it('counts the other series even when there are no payments', async () => {
    await write('rentals.json', { charges: [{ receiptNumber: 6 }] });
    await run();
    expect(await counter()).toBe(6);
  });

  it('never lowers a counter that is already higher', async () => {
    await db.pool.query('UPDATE receipt_counter SET last_number = 50');
    await write('payments.json', [payment({ receiptNumber: 4 })]);
    await run();
    expect(await counter()).toBe(50);
  });

  it('is idempotent: a second run inserts nothing', async () => {
    await write('payments.json', [payment({ id: 'pay-a' }), payment({ id: 'pay-b', receiptNumber: 2 })]);
    await run();
    expect(await run()).toEqual([{ store: 'payments', read: 2, inserted: 0, skipped: 2 }]);
    expect(await createPgPaymentRepository(db.pool).list()).toHaveLength(2);
  });

  it('fails, writing nothing, when two different payments share a receipt number', async () => {
    await write('payments.json', [payment({ id: 'pay-a' }), payment({ id: 'pay-b' })]);
    await expect(run()).rejects.toThrow(/payments/);
    expect(await createPgPaymentRepository(db.pool).list()).toEqual([]);
  });

  it('refuses a file that is not a list of payments, and writes nothing', async () => {
    await write('payments.json', { not: 'an array' });
    await expect(run()).rejects.toThrow(/payments.*Invalid payments file/);
    await write('payments.json', [{ ...payment(), total: 'free' }]);
    await expect(run()).rejects.toThrow(/Invalid payments file/);
    expect(await createPgPaymentRepository(db.pool).list()).toEqual([]);
  });

  it('writes nothing in a dry run but reports the counts', async () => {
    await write('payments.json', [payment()]);
    expect(await run({ dryRun: true })).toEqual([{ store: 'payments', read: 1, inserted: 1, skipped: 0 }]);
    expect(await createPgPaymentRepository(db.pool).list()).toEqual([]);
    expect(await counter()).toBe(0);
  });

  describe('the other files', () => {
    it('stops with the file name when a trial classes file is not valid JSON', async () => {
      await writeFile(join(dir, 'trial-classes.json'), '{ nope');
      await expect(run()).rejects.toThrow(/trial-classes\.json/);
    });
  });
});
