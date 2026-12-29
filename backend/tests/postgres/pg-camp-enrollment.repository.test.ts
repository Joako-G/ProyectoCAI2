import { describe, expect, it, vi } from 'vitest';
import type { CampEnrollment } from '../../src/modules/camp/camp-enrollment.types.js';
import type { CampMedicalRecord } from '../../src/modules/camp/camp-medical.types.js';
import { createPgCampEnrollmentRepository } from '../../src/modules/camp/pg-camp-enrollment.repository.js';
import { createPgCampMedicalRepository } from '../../src/modules/camp/pg-camp-medical.repository.js';
import { usePostgres } from '../helpers/postgres.js';

const ENROLLMENT: CampEnrollment = {
  id: 'camp-1',
  firstName: 'Mora',
  lastName: 'Sintética',
  dni: '50111222',
  birthDate: '2018-05-10',
  address: 'Calle Falsa 123',
  motherPhone: '3825550001',
  turno: 'morning',
  modality: 'fortnight',
  modalityName: 'Quincena',
  startsOn: '2027-01-04',
  endsOn: '2027-01-18',
  pickupPersons: [{ fullName: 'Tío Uno', dni: '20111222', relationship: 'Tío' }],
  consent: { guardianName: 'Tutora Inventada', givenOn: '2026-12-20', recordedBy: 'user-1', recordedAt: '2026-12-23T15:00:00.000Z' },
  createdBy: 'user-1',
  createdAt: '2026-12-23T15:00:00.000Z',
};

const RECORD: CampMedicalRecord = {
  enrollmentId: 'camp-1',
  bloodType: '0 RH+',
  allergic: true,
  allergyDetail: 'Penicilina',
  asthmatic: false,
  epileptic: false,
  heartCondition: false,
  heartConditionDetail: '',
  jointBoneCondition: false,
  jointBoneConditionDetail: '',
  eatingDisorder: false,
  eatingDisorderDetail: '',
  healthRecommendations: '',
  takesMedication: false,
  medicationDetail: '',
  signedBy: 'Tutora Inventada',
  updatedBy: 'user-1',
  updatedAt: '2026-12-23T15:00:00.000Z',
};

const rejection = (promise: Promise<unknown>) => promise.then(() => undefined, (caught: unknown) => caught as Error);

describe('PostgreSQL camp enrollment repositories', () => {
  const db = usePostgres();
  const enrollments = () => createPgCampEnrollmentRepository(db.pool);
  const medical = () => createPgCampMedicalRepository(db.pool);
  const insert = (enrollment: CampEnrollment) => enrollments().inTransaction((tx) => tx.insert(enrollment));

  it('reads back exactly what was stored, without the absent optional fields', async () => {
    await insert(ENROLLMENT);
    expect(await enrollments().find('camp-1')).toStrictEqual(ENROLLMENT);
    expect(await enrollments().list()).toStrictEqual([ENROLLMENT]);
    expect(await enrollments().find('missing')).toBeUndefined();
  });

  it('updates the data and leaves the consent and the creation as they were', async () => {
    await insert(ENROLLMENT);
    const changed: CampEnrollment = { ...ENROLLMENT, turno: 'afternoon', memberId: 'member-1', email: 'familia@club.test', ownPhone: '3825550003', fatherPhone: '3825550002', pickupPersons: [] };
    await enrollments().inTransaction((tx) => tx.update({ ...changed, createdBy: 'other', consent: { ...changed.consent, guardianName: 'Other' } }));
    expect(await enrollments().find('camp-1')).toStrictEqual(changed);
    expect(await enrollments().inTransaction((tx) => tx.lockById('camp-1'))).toStrictEqual(changed);
    expect(await enrollments().inTransaction((tx) => tx.listByDni('50111222'))).toStrictEqual([changed]);
  });

  it.each([
    ['a turno outside the two', { turno: 'night' }],
    ['an end before the start', { endsOn: '2027-01-03' }],
    ['a DNI with dots', { dni: '50.111.222' }],
    ['no parent phone', { motherPhone: undefined }],
  ])('refuses %s even without the validation, without repeating the row', async (_label, override) => {
    const error = await rejection(insert({ ...ENROLLMENT, ...override } as CampEnrollment));
    expect(error).toBeInstanceOf(Error);
    // A driver error carries the failing row, and unhandled errors are logged.
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toMatch(/Sintética|Calle Falsa|Tutora/);
    expect(await enrollments().list()).toEqual([]);
  });

  it('saves one medical record per enrollment and answers the one it replaced', async () => {
    await insert(ENROLLMENT);
    expect(await medical().find('camp-1')).toBeUndefined();
    expect(await medical().save(RECORD)).toBeUndefined();
    expect(await medical().save({ ...RECORD, asthmatic: true })).toStrictEqual(RECORD);
    expect(await medical().find('camp-1')).toStrictEqual({ ...RECORD, asthmatic: true });
    expect((await db.pool.query('SELECT 1 FROM camp_medical_records')).rowCount).toBe(1);
  });

  it('refuses a record without its enrollment, without logging or repeating health data', async () => {
    const log = vi.spyOn(console, 'error');
    const error = await rejection(medical().save(RECORD));
    expect(error?.name).toBe('NotFoundError');
    expect(error?.message).not.toContain('Penicilina');
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('purges the records of the enrollments that start in the range and marks only those', async () => {
    const at = '2027-03-01T03:00:00.000Z';
    await insert(ENROLLMENT);
    await insert({ ...ENROLLMENT, id: 'camp-2', dni: '50111223' });
    await insert({ ...ENROLLMENT, id: 'camp-3', dni: '50111224', startsOn: '2028-01-04', endsOn: '2028-01-18' });
    await medical().save(RECORD);
    await medical().save({ ...RECORD, enrollmentId: 'camp-3' });

    expect(await medical().purge('2026-12-14', '2027-02-28', at)).toBe(1);

    expect(await medical().find('camp-1')).toBeUndefined();
    expect(await medical().find('camp-3')).toBeDefined();
    expect((await enrollments().find('camp-1'))?.medicalPurgedAt).toBe(at);
    expect(await enrollments().find('camp-2')).not.toHaveProperty('medicalPurgedAt');
    expect(await enrollments().find('camp-3')).not.toHaveProperty('medicalPurgedAt');
    expect(await medical().purge('2026-12-14', '2027-02-28', '2027-03-02T03:00:00.000Z')).toBe(0);
    expect((await enrollments().find('camp-1'))?.medicalPurgedAt).toBe(at);

    const error = await rejection(medical().save(RECORD));
    expect(error?.name).toBe('ConflictError');
    expect(error?.message).not.toContain('Penicilina');
    // An edit of the enrollment never clears the mark.
    await enrollments().inTransaction((tx) => tx.update({ ...ENROLLMENT, turno: 'afternoon' }));
    expect((await enrollments().find('camp-1'))?.medicalPurgedAt).toBe(at);
  });

  it('deletes the record with its enrollment, and deleting the record alone leaves the enrollment', async () => {
    await insert(ENROLLMENT);
    await medical().save(RECORD);
    await db.pool.query('DELETE FROM camp_medical_records');
    expect(await enrollments().list()).toHaveLength(1);
    await medical().save(RECORD);
    await db.pool.query('DELETE FROM camp_enrollments');
    expect((await db.pool.query('SELECT 1 FROM camp_medical_records')).rowCount).toBe(0);
  });
});
