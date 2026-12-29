import { describe, expect, it } from 'vitest';
import type { CampCharge } from '../../src/modules/camp/camp-charge.types.js';
import { createPgCampChargeRepository } from '../../src/modules/camp/pg-camp-charge.repository.js';
import { usePostgres } from '../helpers/postgres.js';

const CHARGE: CampCharge = {
  id: 'charge-1',
  receiptNumber: 1,
  requestId: 'camp-request-1',
  enrollmentId: 'camp-1',
  childName: 'Mora Sintética',
  dni: '50111222',
  modality: 'fortnight',
  modalityName: 'Quincena',
  turno: 'morning',
  startsOn: '2027-01-04',
  endsOn: '2027-01-18',
  listPrice: 120_000,
  discount: 'member',
  discountName: 'Socio',
  discountAmount: 20_000,
  amount: 100_000,
  method: 'transfer',
  date: '2026-12-23',
  createdBy: 'user-1',
  createdAt: '2026-12-23T15:00:00.000Z',
};

const rejection = (promise: Promise<unknown>) => promise.then(() => undefined, (caught: unknown) => caught as Error);

describe('PostgreSQL camp charge repository', () => {
  const db = usePostgres();
  const repository = () => createPgCampChargeRepository(db.pool);
  const insert = (charge: CampCharge) => repository().inTransaction((tx) => tx.insert(charge));
  const enroll = () =>
    db.pool.query(
      `INSERT INTO camp_enrollments (id, first_name, last_name, dni, birth_date, address, mother_phone, turno, modality, modality_name, starts_on, ends_on,
         pickup_persons, guardian_name, consent_given_on, consent_recorded_by, consent_recorded_at, created_by, created_at)
       VALUES ('camp-1', 'Mora', 'Sintética', '50111222', '2018-05-10', 'Calle Falsa 123', '3825550001', 'morning', 'fortnight', 'Quincena', '2027-01-04', '2027-01-18',
         '[]', 'Tutora Inventada', '2026-12-20', 'user-1', now(), 'user-1', now())`,
    );

  it('reads back exactly what was stored and takes numbers from the shared series', async () => {
    await enroll();
    await insert(CHARGE);
    expect(await repository().list()).toStrictEqual([CHARGE]);
    expect(await repository().inTransaction((tx) => tx.nextReceiptNumber())).toBe(1);
    expect(await repository().inTransaction((tx) => tx.nextReceiptNumber())).toBe(2);
  });

  it.each([
    ['a second live charge of the enrollment', { id: 'charge-2', receiptNumber: 2, requestId: 'camp-request-2' }],
    ['a reused receipt number', { id: 'charge-2', requestId: 'camp-request-2', annulment: { reason: 'x', by: 'u', at: CHARGE.createdAt } }],
  ])('refuses %s without repeating the row', async (_label, override) => {
    await enroll();
    await insert(CHARGE);
    const error = await rejection(insert({ ...CHARGE, ...override }));
    expect(error).toBeInstanceOf(Error);
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('Sintética');
  });

  it.each([
    ['a total that does not match the discount', { amount: 120_000 }],
    ['a total below one peso', { discountAmount: 120_000, amount: 0 }],
    ['a discount without its name', { discountName: undefined }],
    ['an amount discounted without a discount', { discount: 'none', discountName: undefined }],
    ['an unknown enrollment', { enrollmentId: 'missing' }],
  ])('refuses %s even without the service', async (_label, override) => {
    await enroll();
    await expect(insert({ ...CHARGE, ...override })).rejects.toBeInstanceOf(Error);
    expect(await repository().list()).toEqual([]);
  });
});
