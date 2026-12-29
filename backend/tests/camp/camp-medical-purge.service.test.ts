import { describe, expect, it } from 'vitest';
import { usePostgres } from '../helpers/postgres.js';
import { chargeBody, createChargeContext, enrollmentBody, medicalBody } from './enrollment.helpers.js';

usePostgres();

/** Two enrollments with a medical record and one without, the first one charged. */
async function setup() {
  const context = await createChargeContext();
  const { service, medical, charges, recorded } = context;
  const enroll = (dni: string) => service.create(enrollmentBody({ dni }), 'user-1');
  const [first, second, bare] = [await enroll('50000001'), await enroll('50000002'), await enroll('50000003')];
  await medical.save(first.id, medicalBody(), 'user-1');
  await medical.save(second.id, medicalBody(), 'user-1');
  await charges.charge(chargeBody(first.id), 'user-1');
  recorded.length = 0;
  return { ...context, first, second, bare };
}

const purgeEntry = (actorId: string, count: number) => ({ actorId, action: 'delete', entityType: 'camp_medical_purge', entityId: `2026-12-14_${count}` });

describe('camp medical record purge', () => {
  it('deletes the records of the season and keeps the enrollments and their charges', async () => {
    const { medical, service, charges, recorded, first, bare } = await setup();
    const before = await charges.list();

    expect(await medical.purge('user-1')).toBe(2);

    await expect(medical.get(first.id)).rejects.toThrow('Medical record not found');
    expect(await service.list()).toHaveLength(3);
    expect(await charges.list()).toEqual(before);
    expect((await service.getById(first.id)).medicalPurgedAt).toBe('2026-12-23T15:00:00.000Z');
    expect(await service.getById(bare.id)).not.toHaveProperty('medicalPurgedAt');
    expect(recorded).toEqual([purgeEntry('user-1', 2)]);
  });

  it('does nothing and audits nothing when there is nothing left to delete', async () => {
    const { medical, clock, service, recorded, first } = await setup();
    await medical.purge('user-1');
    recorded.length = 0;
    clock.now = new Date('2027-01-10T15:00:00Z');

    expect(await medical.purge('user-1')).toBe(0);

    expect((await service.getById(first.id)).medicalPurgedAt).toBe('2026-12-23T15:00:00.000Z');
    expect(recorded).toEqual([]);
  });

  it('leaves the records of enrollments that do not start in the current season', async () => {
    const { medical, season, first } = await setup();
    Object.assign(season, { startDate: '2027-12-13', endDate: '2028-02-29' });

    expect(await medical.purge('user-1')).toBe(0);
    expect((await medical.get(first.id)).bloodType).toBe('0 RH+');
  });

  it('refuses to record health data again for a purged enrollment', async () => {
    const { medical, first, bare } = await setup();
    await medical.purge('user-1');

    await expect(medical.save(first.id, medicalBody(), 'user-1')).rejects.toMatchObject({ name: 'ConflictError' });
    await expect(medical.save(bare.id, medicalBody(), 'user-1')).resolves.toBeDefined();
  });

  it('keeps the mark through an edit of the enrollment, without reporting it as changed', async () => {
    const { medical, service, recorded, first } = await setup();
    await medical.purge('user-1');
    recorded.length = 0;

    const updated = await service.update(first.id, enrollmentBody({ dni: '50000001', turno: 'afternoon' }), 'user-1');

    expect(updated.medicalPurgedAt).toBe('2026-12-23T15:00:00.000Z');
    expect(recorded[0]?.changedFields).toEqual(['turno']);
  });

  it('purges by itself only once the club date is after the end of the season', async () => {
    const { medical, clock, recorded } = await setup();
    // 23:00 of 28 February in the club, already 1 March in UTC.
    clock.now = new Date('2027-03-01T02:00:00Z');
    expect(await medical.purgeAfterSeason()).toBe(0);
    expect(recorded).toEqual([]);

    clock.now = new Date('2027-03-01T03:30:00Z');
    expect(await medical.purgeAfterSeason()).toBe(2);
    expect(await medical.purgeAfterSeason()).toBe(0);
    expect(recorded).toEqual([purgeEntry('system', 2)]);
  });
});
