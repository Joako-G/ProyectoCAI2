import { describe, expect, it } from 'vitest';
import type { RentalRepository } from '../../src/modules/rentals/rental.repository.js';
import type { RentalAgreement, RentalCharge, RentalSpace, RentalTenant } from '../../src/modules/rentals/rental.types.js';
import { ConflictError } from '../../src/shared/errors.js';

const AT = '2026-10-01T00:00:00.000Z';
export const space = (overrides: Partial<RentalSpace> = {}): RentalSpace => ({ id: 's1', name: 'Salón', active: true, createdAt: AT, ...overrides });
export const tenant = (overrides: Partial<RentalTenant> = {}): RentalTenant => ({ id: 't1', name: 'Buffet', active: true, createdAt: AT, ...overrides });
export const agreement = (overrides: Partial<RentalAgreement> = {}): RentalAgreement => ({ id: 'a1', tenantId: 't1', spaceId: 's1', monthlyAmount: 50000, active: true, createdAt: AT, ...overrides });
export const charge = (overrides: Partial<RentalCharge> = {}): RentalCharge => ({
  id: 'c1',
  receiptNumber: 1,
  requestId: 'request-0001',
  tenantId: 't1',
  tenantName: 'Buffet',
  spaceId: 's1',
  spaceName: 'Salón',
  agreementId: null,
  period: '2026-10',
  amount: 50000,
  method: 'cash',
  date: '2026-10-05',
  createdBy: 'u1',
  createdAt: '2026-10-05T15:00:00.000Z',
  ...overrides,
});

const annulment = { reason: 'Mistake', by: 'user-head', at: '2026-10-06T10:00:00.000Z' };

/** Stores the catalog rows a charge refers to, and then the given charges, through the repository's own transaction. */
export async function store(repository: RentalRepository, rows: { spaces?: RentalSpace[]; tenants?: RentalTenant[]; agreements?: RentalAgreement[]; charges?: RentalCharge[] } = {}): Promise<void> {
  await repository.inTransaction(async (tx) => {
    for (const row of rows.spaces ?? [space()]) await tx.insert('space', row);
    for (const row of rows.tenants ?? [tenant()]) await tx.insert('tenant', row);
    for (const row of rows.agreements ?? []) await tx.insert('agreement', row);
    for (const row of rows.charges ?? []) await tx.insertCharge(row);
  });
}

/** The behavior every RentalRepository must have. `repository` returns one over the shared storage. */
export function rentalContract(repository: () => RentalRepository): void {
  describe('reading', () => {
    it('answers four empty lists when nothing was written', async () => {
      expect(await repository().read()).toEqual({ spaces: [], tenants: [], agreements: [], charges: [] });
      expect(await repository().listCharges()).toEqual([]);
    });

    it('answers every field as written, club dates as text, each collection in the order it was stored', async () => {
      const spaces = [space({ id: 's2', name: 'Quincho', active: false }), space()];
      const tenants = [tenant({ id: 't2', name: 'Kiosco', contact: '351-555', taxId: '20123456789' }), tenant()];
      const agreements = [agreement({ id: 'a2', tenantId: 't2', spaceId: 's2', active: false }), agreement()];
      const charges = [
        charge({ id: 'c2', receiptNumber: 5, requestId: 'request-0002', tenantId: 't2', spaceId: 's2', agreementId: 'a2', period: '2026-09', method: 'transfer', transferReference: 'REF-1', transferDate: '2026-09-04', annulment }),
        charge(),
      ];
      await store(repository(), { spaces, tenants, agreements, charges });
      expect(await repository().read()).toEqual({ spaces, tenants, agreements, charges });
      expect(await repository().listCharges()).toEqual(charges);
    });

    it('leaves out the optional fields a row does not have', async () => {
      await store(repository(), { agreements: [agreement()], charges: [charge()] });
      const data = await repository().read();
      expect(Object.keys(data.tenants[0]!).sort()).toEqual(['active', 'createdAt', 'id', 'name']);
      expect(Object.keys(data.charges[0]!)).not.toContain('transferReference');
      expect(Object.keys(data.charges[0]!)).not.toContain('annulment');
    });
  });

  describe('the catalogs', () => {
    it('gets a row by id, and answers undefined for one that does not exist', async () => {
      await store(repository());
      expect(await repository().inTransaction((tx) => tx.get('space', 's1', 'share'))).toEqual(space());
      expect(await repository().inTransaction((tx) => tx.get('tenant', 't1', 'update'))).toEqual(tenant());
      expect(await repository().inTransaction((tx) => tx.get('agreement', 'missing', 'share'))).toBeUndefined();
    });

    it('replaces a row, a tenant losing the contact and tax id it no longer has', async () => {
      await store(repository(), { tenants: [tenant({ contact: '351', taxId: '20123456789' })] });
      await repository().inTransaction((tx) => tx.update('tenant', tenant({ name: 'Buffet Sol' })));
      expect((await repository().read()).tenants).toEqual([tenant({ name: 'Buffet Sol' })]);
    });

    it('keeps space names unique ignoring case and accents, inactive spaces included', async () => {
      await store(repository(), { spaces: [space({ name: 'Cancha Cubierta', active: false })] });
      const other = space({ id: 's2', name: 'CÁNCHA cubierta' });
      const error = await repository().inTransaction((tx) => tx.insert('space', other)).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as Error).message).toBe('A space with this name already exists');
      await repository().inTransaction((tx) => tx.insert('space', space({ id: 's3', name: 'Quincho' })));
      await expect(repository().inTransaction((tx) => tx.update('space', space({ id: 's3', name: 'cancha cubierta' })))).rejects.toBeInstanceOf(ConflictError);
    });

    it('lets a space keep its own name when it is saved again', async () => {
      await store(repository());
      await expect(repository().inTransaction((tx) => tx.update('space', space({ name: 'SALON' })))).resolves.toBeUndefined();
    });

    it('allows one active agreement per tenant and space, and any number of inactive ones', async () => {
      await store(repository(), { agreements: [agreement({ active: false }), agreement({ id: 'a2', active: false })] });
      await repository().inTransaction((tx) => tx.insert('agreement', agreement({ id: 'a3' })));
      const error = await repository().inTransaction((tx) => tx.insert('agreement', agreement({ id: 'a4' }))).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as Error).message).toBe('This tenant already has an active agreement for this space');
      await expect(repository().inTransaction((tx) => tx.update('agreement', agreement({ id: 'a1', active: true })))).rejects.toBeInstanceOf(ConflictError);
    });

    it('finds the active agreement of a tenant for a space', async () => {
      await store(repository(), { agreements: [agreement({ active: false }), agreement({ id: 'a2' })] });
      expect(await repository().inTransaction((tx) => tx.findActiveAgreement('t1', 's1'))).toMatchObject({ id: 'a2' });
      expect(await repository().inTransaction((tx) => tx.findActiveAgreement('t1', 'other'))).toBeUndefined();
    });

    it('refuses an agreement for a tenant or space that does not exist', async () => {
      await store(repository());
      await expect(repository().inTransaction((tx) => tx.insert('agreement', agreement({ tenantId: 'missing' })))).rejects.toThrow();
    });
  });

  describe('charges', () => {
    it('finds a charge by its request id, ignoring an annulled one', async () => {
      await store(repository(), { charges: [charge({ annulment }), charge({ id: 'c2', receiptNumber: 2, requestId: 'request-0002', period: '2026-11' })] });
      expect(await repository().inTransaction((tx) => tx.findChargeByRequestId('request-0001'))).toBeUndefined();
      expect(await repository().inTransaction((tx) => tx.findChargeByRequestId('request-0002'))).toMatchObject({ id: 'c2' });
    });

    it('knows which months of a tenant and space are charged, annulled charges not counting', async () => {
      await store(repository(), { charges: [charge({ annulment }), charge({ id: 'c2', receiptNumber: 2, requestId: 'request-0002', period: '2026-11' })] });
      expect(await repository().inTransaction((tx) => tx.isMonthCharged('t1', 's1', '2026-10'))).toBe(false);
      expect(await repository().inTransaction((tx) => tx.isMonthCharged('t1', 's1', '2026-11'))).toBe(true);
      expect(await repository().inTransaction((tx) => tx.isMonthCharged('t1', 'other', '2026-11'))).toBe(false);
    });

    it('takes consecutive receipt numbers from the shared counter', async () => {
      const numbers = await repository().inTransaction(async (tx) => [await tx.nextReceiptNumber(), await tx.nextReceiptNumber()]);
      expect(numbers).toEqual([1, 2]);
    });

    it('rolls back everything, receipt number included, when the work fails', async () => {
      await store(repository());
      await expect(repository().inTransaction(async (tx) => {
        await tx.insertCharge(charge({ receiptNumber: await tx.nextReceiptNumber() }));
        throw new Error('boom');
      })).rejects.toThrow('boom');
      expect(await repository().listCharges()).toEqual([]);
      expect(await repository().inTransaction((tx) => tx.nextReceiptNumber())).toBe(1);
    });

    it('annuls a charge and keeps its receipt number', async () => {
      await store(repository(), { charges: [charge()] });
      const annulled = await repository().inTransaction(async (tx) => {
        expect(await tx.lockChargeForAnnulment('c1')).toMatchObject({ id: 'c1' });
        return tx.annulCharge('c1', annulment);
      });
      expect(annulled).toEqual(charge({ annulment }));
      expect(await repository().listCharges()).toEqual([charge({ annulment })]);
    });

    it('answers undefined when the charge to annul does not exist', async () => {
      expect(await repository().inTransaction((tx) => tx.lockChargeForAnnulment('missing'))).toBeUndefined();
    });

    it('refuses a repeated receipt number', async () => {
      await store(repository(), { charges: [charge()] });
      await expect(store(repository(), { spaces: [], tenants: [], charges: [charge({ id: 'c2', requestId: 'request-0002', period: '2026-11' })] })).rejects.toThrow();
    });

    it('refuses a second live charge with the same request id, with a conflict', async () => {
      await store(repository(), { charges: [charge()] });
      const error = await repository().inTransaction((tx) => tx.insertCharge(charge({ id: 'c2', receiptNumber: 2, period: '2026-11' }))).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as Error).message).toBe('Request id was already used for a different rental charge');
    });

    it('refuses a second live charge for the same tenant, space and month, with a conflict', async () => {
      await store(repository(), { charges: [charge()] });
      const error = await repository().inTransaction((tx) => tx.insertCharge(charge({ id: 'c2', receiptNumber: 2, requestId: 'request-0002' }))).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as Error).message).toBe('This month was already charged for this tenant and space');
    });

    it('lets a request id and a month be used again once their charge was annulled', async () => {
      await store(repository(), { charges: [charge({ annulment }), charge({ id: 'c2', receiptNumber: 2 })] });
      expect(await repository().listCharges()).toHaveLength(2);
    });

    it('refuses a charge for a tenant, space or agreement that does not exist', async () => {
      await store(repository());
      await expect(repository().inTransaction((tx) => tx.insertCharge(charge({ tenantId: 'missing' })))).rejects.toThrow();
      await expect(repository().inTransaction((tx) => tx.insertCharge(charge({ agreementId: 'missing' })))).rejects.toThrow();
    });
  });
}
