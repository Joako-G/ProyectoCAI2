import { describe, expect, it } from 'vitest';
import { ConflictError, NotFoundError, ValidationError } from '../../src/shared/errors.js';
import { createEnrollmentContext, DAILY_RATE, enrollmentBody, medicalBody, NOW } from './enrollment.helpers.js';

const ACTOR = 'user-secretary';

describe('camp enrollment service', () => {
  it('computes the end date, records the consent and audits without any value', async () => {
    const { service, recorded } = await createEnrollmentContext();
    // The last day of a price with a fixed length is never taken from the request.
    const created = await service.create(enrollmentBody({ endsOn: '2027-02-28' }), ACTOR);
    expect(created).toMatchObject({
      modalityName: 'Quincena',
      endsOn: '2027-01-18',
      createdBy: ACTOR,
      createdAt: NOW.toISOString(),
      consent: { guardianName: 'Tutora Inventada', givenOn: '2026-12-20', recordedBy: ACTOR, recordedAt: NOW.toISOString() },
    });
    expect(created).not.toHaveProperty('memberId');
    expect(await service.getById(created.id)).toEqual(created);
    expect(recorded).toEqual([{ actorId: ACTOR, action: 'create', entityType: 'camp_enrollment', entityId: created.id }]);
  });

  it('links the member with the same DNI', async () => {
    const { service } = await createEnrollmentContext([{ id: 'member-1', dni: '50111222' }]);
    expect((await service.create(enrollmentBody({ dni: '50.111.222' }), ACTOR)).memberId).toBe('member-1');
  });

  it.each(['2026-12-13', '2027-03-01'])('refuses a start date outside the season: %s', async (startsOn) => {
    const { service, recorded } = await createEnrollmentContext();
    await expect(service.create(enrollmentBody({ startsOn }), ACTOR)).rejects.toMatchObject({ fieldErrors: { startsOn: expect.any(String) } });
    expect(recorded).toEqual([]);
  });

  it.each(['2026-12-14', '2027-02-26'])('accepts a start date on the edge of the season: %s', async (startsOn) => {
    const { service } = await createEnrollmentContext();
    await expect(service.create(enrollmentBody({ startsOn }), ACTOR)).resolves.toMatchObject({ startsOn });
  });

  it.each([
    ['month', '2027-01-29', '2027-01-31'],
    ['month', '2027-02-15', '2027-02-28'],
    ['fortnight', '2027-02-12', '2027-02-26'],
    ['fortnight', '2027-02-15', '2027-02-28'],
    ['week', '2027-02-22', '2027-02-28'],
    ['week', '2027-02-24', '2027-02-28'],
    ['month', '2027-02-26', '2027-02-28'],
  ])('ends a %s from %s with the season at the latest', async (modality, startsOn, endsOn) => {
    const { service } = await createEnrollmentContext();
    await expect(service.create(enrollmentBody({ modality, startsOn }), ACTOR)).resolves.toMatchObject({ endsOn });
  });

  it.each(['2027-01-09', '2027-01-10', '2027-02-28'])('refuses to start on a weekend: %s', async (startsOn) => {
    const { service, recorded } = await createEnrollmentContext();
    await expect(service.create(enrollmentBody({ startsOn }), ACTOR)).rejects.toMatchObject({ fieldErrors: { startsOn: expect.stringContaining('Monday to Friday') } });
    expect(recorded).toEqual([]);
  });

  it('checks the weekday on an update only when the start date changes', async () => {
    const { service, pool } = await createEnrollmentContext();
    const created = await service.create(enrollmentBody(), ACTOR);
    await expect(service.update(created.id, enrollmentBody({ startsOn: '2027-01-09' }), ACTOR)).rejects.toBeInstanceOf(ValidationError);

    // Enrolled before the rule existed: a phone can still be corrected.
    await pool.query("UPDATE camp_enrollments SET starts_on = '2027-01-09' WHERE id = $1", [created.id]);
    const updated = await service.update(created.id, enrollmentBody({ startsOn: '2027-01-09', motherPhone: '3825550009' }), ACTOR);
    expect(updated.motherPhone).toBe('3825550009');
  });

  it('cuts a changed period at the season end, and keeps the stored end when only other data changes', async () => {
    const { service, pool } = await createEnrollmentContext();
    const created = await service.create(enrollmentBody(), ACTOR);
    const late = { modality: 'month', startsOn: '2027-02-10' };
    await expect(service.update(created.id, enrollmentBody(late), ACTOR)).resolves.toMatchObject({ endsOn: '2027-02-28' });

    // Agreed with another season end: correcting a phone must not move it.
    await pool.query("UPDATE camp_enrollments SET ends_on = '2027-02-20' WHERE id = $1", [created.id]);
    const updated = await service.update(created.id, enrollmentBody({ ...late, motherPhone: '3825550009' }), ACTOR);
    expect(updated).toMatchObject({ motherPhone: '3825550009', endsOn: '2027-02-20' });
  });

  describe('with a price per day', () => {
    const daily = (overrides: Record<string, unknown> = {}) => enrollmentBody({ modality: 'day', startsOn: '2027-01-07', endsOn: '2027-01-12', ...overrides });
    const context = async () => {
      const created = await createEnrollmentContext();
      created.season.rates.push({ ...DAILY_RATE });
      return created;
    };

    it('takes the last day from the request, a single day included', async () => {
      const { service } = await context();
      await expect(service.create(daily(), ACTOR)).resolves.toMatchObject({ modalityName: 'Día suelto', endsOn: '2027-01-12' });
      await expect(service.create(daily({ dni: '50111333', endsOn: '2027-01-07' }), ACTOR)).resolves.toMatchObject({ endsOn: '2027-01-07' });
    });

    it.each([
      ['no last day', undefined],
      ['a last day before the first', '2027-01-06'],
      ['a last day after the season', '2027-03-01'],
      ['a last day on a weekend', '2027-01-09'],
    ])('refuses %s', async (_label, endsOn) => {
      const { service } = await context();
      await expect(service.create(daily({ endsOn }), ACTOR)).rejects.toMatchObject({ fieldErrors: { endsOn: expect.any(String) } });
    });

    it('changes the last day on an update, and keeps it when it is not sent', async () => {
      const { service } = await context();
      const { id } = await service.create(daily(), ACTOR);
      await expect(service.update(id, daily({ endsOn: '2027-01-14' }), ACTOR)).resolves.toMatchObject({ endsOn: '2027-01-14' });
      await expect(service.update(id, daily({ endsOn: undefined, address: 'Otra 1' }), ACTOR)).resolves.toMatchObject({ endsOn: '2027-01-14' });
    });
  });

  it('refuses a modality without a price, but keeps the one an enrollment already had', async () => {
    const { service, season } = await createEnrollmentContext();
    await expect(service.create(enrollmentBody({ modality: 'year' }), ACTOR)).rejects.toMatchObject({ fieldErrors: { modality: expect.any(String) } });
    const { id } = await service.create(enrollmentBody(), ACTOR);
    season.rates = season.rates.filter((rate) => rate.id !== 'fortnight');
    await expect(service.update(id, enrollmentBody({ address: 'Otra 1' }), ACTOR)).resolves.toMatchObject({ modalityName: 'Quincena', endsOn: '2027-01-18' });
  });

  // The first one covers 2027-01-04 to 2027-01-18, both included.
  it.each([
    ['the same period', '2027-01-04', 'afternoon'],
    ['starting on its last day', '2027-01-18', 'morning'],
    ['ending on its first day', '2026-12-21', 'morning'],
  ])('refuses a second enrollment of one DNI for %s', async (_label, startsOn, turno) => {
    const { service, recorded } = await createEnrollmentContext();
    await service.create(enrollmentBody(), ACTOR);
    await expect(service.create(enrollmentBody({ startsOn, turno }), ACTOR)).rejects.toBeInstanceOf(ConflictError);
    expect(await service.list()).toHaveLength(1);
    expect(recorded).toHaveLength(1);
  });

  it('accepts the next period of one DNI and another DNI in the same period', async () => {
    const { service } = await createEnrollmentContext();
    await service.create(enrollmentBody(), ACTOR);
    await service.create(enrollmentBody({ startsOn: '2027-01-19' }), ACTOR);
    await service.create(enrollmentBody({ dni: '50111333' }), ACTOR);
    expect(await service.list()).toHaveLength(3);
  });

  it('lets only one of two simultaneous enrollments of one DNI in', async () => {
    const { service } = await createEnrollmentContext();
    const results = await Promise.allSettled([service.create(enrollmentBody(), ACTOR), service.create(enrollmentBody(), ACTOR)]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('updates the data and the pick-up list, keeps the consent and audits the changed field names', async () => {
    const { service, recorded } = await createEnrollmentContext([{ id: 'member-1', dni: '50111333' }]);
    const created = await service.create(enrollmentBody({ pickupPersons: [{ fullName: 'Tío Uno', dni: '20111222', relationship: 'Tío' }] }), ACTOR);
    await service.update(created.id, enrollmentBody({ pickupPersons: created.pickupPersons }), ACTOR);
    expect(recorded.at(-1)).toEqual({ actorId: ACTOR, action: 'update', entityType: 'camp_enrollment', entityId: created.id, changedFields: [] });

    const updated = await service.update(created.id, enrollmentBody({ dni: '50111333', modality: 'month', consent: { guardianName: 'Otra', givenOn: '2026-12-01' } }), ACTOR);
    expect(updated).toMatchObject({ dni: '50111333', memberId: 'member-1', endsOn: '2027-01-31', pickupPersons: [], consent: created.consent, createdAt: created.createdAt });
    expect(await service.getById(created.id)).toEqual(updated);
    expect(recorded.at(-1)!.changedFields).toEqual(['dni', 'endsOn', 'memberId', 'modality', 'pickupPersons']);
  });

  it('refuses an update that overlaps another enrollment of the DNI or moves the start out of the season', async () => {
    const { service } = await createEnrollmentContext();
    await service.create(enrollmentBody(), ACTOR);
    const second = await service.create(enrollmentBody({ startsOn: '2027-02-01' }), ACTOR);
    await expect(service.update(second.id, enrollmentBody({ startsOn: '2027-01-11' }), ACTOR)).rejects.toBeInstanceOf(ConflictError);
    await expect(service.update(second.id, enrollmentBody({ startsOn: '2027-03-05' }), ACTOR)).rejects.toBeInstanceOf(ValidationError);
    await expect(service.update('missing', enrollmentBody(), ACTOR)).rejects.toBeInstanceOf(NotFoundError);
    expect(await service.getById(second.id)).toEqual(second);
  });

  it('checks the minimum age on an update only when the birth date changes', async () => {
    const { service, pool } = await createEnrollmentContext();
    const created = await service.create(enrollmentBody(), ACTOR);
    await expect(service.update(created.id, enrollmentBody({ birthDate: '2022-06-01' }), ACTOR)).rejects.toMatchObject({ fieldErrors: { birthDate: expect.any(String) } });

    // Enrolled before the rule existed: a phone can still be corrected.
    await pool.query("UPDATE camp_enrollments SET birth_date = '2022-06-01' WHERE id = $1", [created.id]);
    const updated = await service.update(created.id, enrollmentBody({ birthDate: '2022-06-01', motherPhone: '3825550009' }), ACTOR);
    expect(updated.motherPhone).toBe('3825550009');
  });

  it('filters by turno, modality, day, period and DNI, ordered by name', async () => {
    const { service } = await createEnrollmentContext();
    const zoe = await service.create(enrollmentBody({ firstName: 'Zoe', lastName: 'Zeta', dni: '50000001' }), ACTOR);
    const ana = await service.create(enrollmentBody({ firstName: 'Ana', lastName: 'Alfa', dni: '50000002', turno: 'afternoon', modality: 'month', startsOn: '2027-02-01' }), ACTOR);
    const ids = async (query: Record<string, string>) => (await service.list(query)).map((row) => row.id);

    expect(await ids({})).toEqual([ana.id, zoe.id]);
    expect(await ids({ turno: 'morning' })).toEqual([zoe.id]);
    expect(await ids({ modality: 'month' })).toEqual([ana.id]);
    expect(await ids({ date: '2027-01-18' })).toEqual([zoe.id]);
    expect(await ids({ date: '2027-01-19' })).toEqual([]);
    expect(await ids({ from: '2027-01-18', to: '2027-01-31' })).toEqual([zoe.id]);
    expect(await ids({ from: '2027-01-19' })).toEqual([ana.id]);
    expect(await ids({ to: '2027-01-03' })).toEqual([]);
    expect(await ids({ dni: '000002' })).toEqual([ana.id]);
  });
});

describe('camp medical record service', () => {
  it('saves one record per enrollment and audits field names only', async () => {
    const { service, medical, recorded } = await createEnrollmentContext();
    const { id } = await service.create(enrollmentBody(), ACTOR);
    await expect(medical.get(id)).rejects.toBeInstanceOf(NotFoundError);

    const saved = await medical.save(id, medicalBody(), ACTOR);
    expect(saved).toMatchObject({ enrollmentId: id, allergyDetail: 'Penicilina', updatedBy: ACTOR, updatedAt: NOW.toISOString() });
    expect(recorded.at(-1)).toEqual({ actorId: ACTOR, action: 'create', entityType: 'camp_medical_record', entityId: id });

    await medical.save(id, medicalBody({ asthmatic: true, allergic: false }), ACTOR);
    expect(await medical.get(id)).toMatchObject({ asthmatic: true, allergic: false, allergyDetail: '' });
    expect(recorded.at(-1)).toEqual({ actorId: ACTOR, action: 'update', entityType: 'camp_medical_record', entityId: id, changedFields: ['allergic', 'allergyDetail', 'asthmatic'] });
    expect(JSON.stringify(recorded)).not.toMatch(/Penicilina|0 RH|protector|Tutora|50111222|Sintética/);
  });

  it('keeps the medical record out of the enrollment and its list', async () => {
    const { service, medical } = await createEnrollmentContext();
    const { id } = await service.create(enrollmentBody(), ACTOR);
    await medical.save(id, medicalBody(), ACTOR);
    expect(JSON.stringify([await service.getById(id), await service.list()])).not.toMatch(/Penicilina|bloodType|allergic/);
  });

  it('refuses a record for an unknown enrollment', async () => {
    const { medical, recorded } = await createEnrollmentContext();
    await expect(medical.save('missing', medicalBody(), ACTOR)).rejects.toBeInstanceOf(NotFoundError);
    await expect(medical.get('missing')).rejects.toBeInstanceOf(NotFoundError);
    expect(recorded).toEqual([]);
  });
});
