import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createJsonRentalRepository } from '../../src/modules/rentals/json-rental.repository.js';
import type { RentalCharge, RentalData } from '../../src/modules/rentals/rental.types.js';

const dirs: string[] = [];

async function fileWith(content: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'rental-repo-'));
  dirs.push(dir);
  const path = join(dir, 'rentals.json');
  await writeFile(path, content);
  return path;
}

afterEach(async () => {
  while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true });
});

const charge: RentalCharge = {
  id: 'c1', receiptNumber: 1, requestId: 'request-0001', tenantId: 't1', tenantName: 'Buffet', spaceId: 's1', spaceName: 'Salón', agreementId: null,
  period: '2026-10', amount: 50000, method: 'cash', date: '2026-10-05', createdBy: 'u1', createdAt: '2026-10-05T15:00:00.000Z',
};
const data: RentalData = {
  spaces: [{ id: 's1', name: 'Salón', active: true, createdAt: '2026-10-01T00:00:00.000Z' }],
  tenants: [{ id: 't1', name: 'Buffet', contact: '351', taxId: '20123456789', active: true, createdAt: '2026-10-01T00:00:00.000Z' }],
  agreements: [{ id: 'a1', tenantId: 't1', spaceId: 's1', monthlyAmount: 50000, active: false, createdAt: '2026-10-01T00:00:00.000Z' }],
  charges: [charge],
};

describe('json rental repository', () => {
  it('reads a missing file as an empty store and mutates it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'rental-repo-'));
    dirs.push(dir);
    const repository = createJsonRentalRepository(join(dir, 'rentals.json'));

    expect(await repository.read()).toEqual({ spaces: [], tenants: [], agreements: [], charges: [] });
    expect(await repository.mutate((current) => ({ data: { ...current, charges: [charge] }, result: 'ok' }))).toBe('ok');
    expect((await repository.read()).charges).toEqual([charge]);
  });

  it('reads a full store, an annulment, a transfer reference and a linked agreement', async () => {
    const full: RentalData = {
      ...data,
      charges: [{ ...charge, agreementId: 'a1', method: 'transfer', transferReference: 'REF-1', transferDate: '2026-10-04', annulment: { reason: 'x', by: 'u2', at: '2026-10-06T10:00:00.000Z' } }],
    };
    expect(await createJsonRentalRepository(await fileWith(JSON.stringify(full))).read()).toEqual(full);
  });

  it('writes nothing when the change throws', async () => {
    const path = await fileWith(JSON.stringify(data));
    const before = await readFile(path, 'utf8');
    await expect(createJsonRentalRepository(path).mutate(() => { throw new Error('refused'); })).rejects.toThrow('refused');
    expect(await readFile(path, 'utf8')).toBe(before);
  });

  it.each([
    ['an array', '[]'],
    ['a store without charges', JSON.stringify({ spaces: [], tenants: [], agreements: [] })],
    ['a space without a name', JSON.stringify({ ...data, spaces: [{ id: 's1', active: true, createdAt: 'x' }] })],
    ['a tenant with a tax id with dashes', JSON.stringify({ ...data, tenants: [{ ...data.tenants[0], taxId: '20-12345678-9' }] })],
    ['an agreement with a fractional amount', JSON.stringify({ ...data, agreements: [{ ...data.agreements[0], monthlyAmount: 1.5 }] })],
    ['a charge with a receipt number of zero', JSON.stringify({ ...data, charges: [{ ...charge, receiptNumber: 0 }] })],
    ['a charge with a bad period', JSON.stringify({ ...data, charges: [{ ...charge, period: '2026-13' }] })],
    ['a charge with an unknown method', JSON.stringify({ ...data, charges: [{ ...charge, method: 'bitcoin' }] })],
    ['a charge with a date that is not a calendar day', JSON.stringify({ ...data, charges: [{ ...charge, date: '2026-02-30' }] })],
    ['a charge with an agreement id that is not text or null', JSON.stringify({ ...data, charges: [{ ...charge, agreementId: 4 }] })],
    ['a half-written annulment', JSON.stringify({ ...data, charges: [{ ...charge, annulment: { reason: 'x' } }] })],
  ])('refuses to read %s', async (_name, content) => {
    await expect(createJsonRentalRepository(await fileWith(content)).read()).rejects.toThrow(/Invalid rentals file/);
  });

  it('refuses to mutate a malformed file and leaves it byte for byte as it was', async () => {
    const content = JSON.stringify({ ...data, charges: [{ ...charge, amount: -5 }] });
    const path = await fileWith(content);

    await expect(createJsonRentalRepository(path).mutate((current) => ({ data: current, result: 1 }))).rejects.toThrow(/Invalid rentals file/);
    expect(await readFile(path, 'utf8')).toBe(content);
  });
});
