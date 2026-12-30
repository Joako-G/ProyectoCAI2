import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditRecordInput } from '../../src/modules/audit/audit.types.js';
import type { ChargeConcept } from '../../src/modules/payments/charge.types.js';
import { createScholarshipService } from '../../src/modules/scholarships/scholarship.service.js';
import { ConflictError, NotFoundError, ValidationError } from '../../src/shared/errors.js';
import { ACTOR, MEMBER_ID, createTestContext, membership } from '../payments/payment.helpers.js';
import { HALF, TOTAL } from './scholarship.helpers.js';

const OCTOBER = '2026-10';
const FEES: ChargeConcept[] = [{ kind: 'socialFee', period: OCTOBER }, { kind: 'activityFee', period: OCTOBER, disciplineId: 'basket' }];
const person = { memberNumber: '0007', firstName: 'Lucía', lastName: 'Ríos' };

afterEach(() => vi.restoreAllMocks());

async function setup(options: Parameters<typeof createTestContext>[0] = {}) {
  const context = await createTestContext(options);
  const entries: AuditRecordInput[] = [];
  const members = context.members.map((member) => ({ ...person, ...member }));
  const scholarships = createScholarshipService({
    repository: context.scholarships,
    members: {
      list: async () => members,
      getById: async (id) => {
        const member = members.find((candidate) => candidate.id === id);
        if (!member) throw new NotFoundError('Member not found');
        return member;
      },
    },
    pricing: context.pricing,
    audit: { record: async (entry) => void entries.push(entry) },
    deregistrations: context.deregistrations,
    now: options.now ?? (() => new Date('2026-10-05T15:00:00Z')),
  });
  const total = await scholarships.createType({ name: 'Beca total', coverage: TOTAL, durationMonths: 12, surcharge: false }, ACTOR);
  const half = await scholarships.createType({ name: 'Media beca', coverage: HALF, durationMonths: null, surcharge: true }, ACTOR);
  entries.length = 0;
  return { ...context, scholarships, entries, total, half };
}

describe('the kinds of scholarship', () => {
  it('ships with the total and the half scholarship', async () => {
    // The seed rows of migration 215 are emptied with every other table between tests, so the file itself is read.
    const { readFile } = await import('node:fs/promises');
    const sql = await readFile('src/database/migrations/215_create_scholarships.sql', 'utf8');
    expect(sql).toContain(`'Beca total'`);
    expect(sql).toContain(`'Media beca'`);
  });

  it('refuses a name already taken, ignoring case and accents', async () => {
    const { scholarships } = await setup();
    await expect(scholarships.createType({ name: 'BECA TOTÁL', coverage: TOTAL, durationMonths: 1, surcharge: false }, ACTOR)).rejects.toThrow(ConflictError);
  });

  it('edits, retires and brings back a kind, and audits each one without values', async () => {
    const { scholarships, total, entries } = await setup();
    await scholarships.updateType(total.id, { name: 'Beca completa', coverage: TOTAL, durationMonths: 1, surcharge: false }, ACTOR);
    await scholarships.deactivateType(total.id, ACTOR);
    await expect(scholarships.deactivateType(total.id, ACTOR)).rejects.toThrow(ConflictError);
    expect((await scholarships.listTypes('active')).map(({ name }) => name)).toEqual(['Media beca']);
    await scholarships.reactivateType(total.id, ACTOR);
    expect(entries).toEqual([
      { actorId: ACTOR, action: 'update', entityType: 'scholarship_type', entityId: total.id, changedFields: ['durationMonths', 'name'] },
      { actorId: ACTOR, action: 'deactivate', entityType: 'scholarship_type', entityId: total.id },
      { actorId: ACTOR, action: 'reactivate', entityType: 'scholarship_type', entityId: total.id },
    ]);
  });
});

describe('granting a scholarship', () => {
  it('takes the last month from the kind, unless the secretary chose one', async () => {
    const { scholarships, total, half } = await setup();
    const first = await scholarships.grant(MEMBER_ID, { typeId: total.id, from: OCTOBER }, ACTOR);
    expect(first).toMatchObject({ memberId: MEMBER_ID, name: 'Beca total', coverage: TOTAL, from: OCTOBER, through: '2027-09' });
    const second = await scholarships.grant(MEMBER_ID, { typeId: half.id, from: '2026-08', through: '2026-09' }, ACTOR);
    expect(second.through).toBe('2026-09');
  });

  it('refuses a second one in the same months, and allows it once the first was annulled', async () => {
    const { scholarships, total, half } = await setup();
    const first = await scholarships.grant(MEMBER_ID, { typeId: total.id, from: OCTOBER, through: null }, ACTOR);
    await expect(scholarships.grant(MEMBER_ID, { typeId: half.id, from: '2027-03' }, ACTOR)).rejects.toThrow(ConflictError);
    await scholarships.annul(first.id, ACTOR);
    await expect(scholarships.grant(MEMBER_ID, { typeId: half.id, from: '2027-03' }, ACTOR)).resolves.toMatchObject({ name: 'Media beca' });
  });

  it('lets only one of two simultaneous grants through', async () => {
    const { scholarships, total, half } = await setup();
    const results = await Promise.allSettled([total, half].map(({ id }) => scholarships.grant(MEMBER_ID, { typeId: id, from: OCTOBER }, ACTOR)));
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('refuses a retired kind, an inactive member, an unknown member and a start more than a year ahead', async () => {
    const { scholarships, total } = await setup({ members: [{ id: MEMBER_ID, status: 'active' }, { id: 'gone', status: 'inactive' }] });
    const grant = (memberId: string, from = OCTOBER) => scholarships.grant(memberId, { typeId: total.id, from }, ACTOR);
    await expect(grant('gone')).rejects.toThrow(ConflictError);
    await expect(grant('nobody')).rejects.toThrow(NotFoundError);
    await expect(grant(MEMBER_ID, '2062-10')).rejects.toThrow(ValidationError);
    await scholarships.deactivateType(total.id, ACTOR);
    await expect(grant(MEMBER_ID)).rejects.toThrow(ConflictError);
  });

  it('keeps what was granted when the kind changes later', async () => {
    const { scholarships, total, service } = await setup({ memberships: [membership('basket', '2026-10-01')] });
    await scholarships.grant(MEMBER_ID, { typeId: total.id, from: OCTOBER }, ACTOR);
    await scholarships.updateType(total.id, { name: 'Beca chica', coverage: HALF, durationMonths: 1, surcharge: true }, ACTOR);
    expect((await service.account(MEMBER_ID)).owed).toEqual([]);
  });

  it('lists the scholars with who holds each one, and never logs the note', async () => {
    const { scholarships, total, entries } = await setup();
    const { id } = await scholarships.grant(MEMBER_ID, { typeId: total.id, from: OCTOBER, note: 'Nota de la familia' }, ACTOR);
    expect(await scholarships.list()).toMatchObject([{ id, memberNumber: '0007', memberName: 'Lucía Ríos', note: 'Nota de la familia' }]);
    expect(await scholarships.list('someone-else')).toEqual([]);
    expect(entries).toEqual([{ actorId: ACTOR, action: 'create', entityType: 'member_scholarship', entityId: MEMBER_ID }]);
  });
});

describe('ending a scholarship', () => {
  it('sets an earlier last month, never a later one nor one before it began', async () => {
    const { scholarships, total, entries } = await setup();
    const { id } = await scholarships.grant(MEMBER_ID, { typeId: total.id, from: OCTOBER }, ACTOR);
    await expect(scholarships.end(id, '2026-09', ACTOR)).rejects.toThrow(ValidationError);
    await expect(scholarships.end(id, '2027-09', ACTOR)).rejects.toThrow(ValidationError);
    expect((await scholarships.end(id, '2026-12', ACTOR)).through).toBe('2026-12');
    expect(entries.at(-1)).toEqual({ actorId: ACTOR, action: 'close', entityType: 'member_scholarship', entityId: MEMBER_ID });
  });

  it('cannot change one that was annulled', async () => {
    const { scholarships, total } = await setup();
    const { id } = await scholarships.grant(MEMBER_ID, { typeId: total.id, from: OCTOBER }, ACTOR);
    await scholarships.annul(id, ACTOR);
    await expect(scholarships.end(id, OCTOBER, ACTOR)).rejects.toThrow(ConflictError);
    await expect(scholarships.annul(id, ACTOR)).rejects.toThrow(ConflictError);
  });
});

describe('the account of a scholar', () => {
  const memberships = [membership('basket', '2026-10-01')];

  it('is up to date, with nothing to pay, and says which scholarship it holds', async () => {
    const { scholarships, total, service } = await setup({ memberships });
    await scholarships.grant(MEMBER_ID, { typeId: total.id, from: OCTOBER }, ACTOR);
    expect(await service.account(MEMBER_ID)).toMatchObject({ standing: 'up_to_date', owed: [], scholarship: { name: 'Beca total', through: '2027-09' } });
  });

  it('charges a half scholar the social fee alone', async () => {
    const { scholarships, half, service } = await setup({ memberships });
    await scholarships.grant(MEMBER_ID, { typeId: half.id, from: OCTOBER }, ACTOR);
    expect((await service.account(MEMBER_ID)).owed).toEqual([{ period: OCTOBER, concepts: [FEES[0]] }]);
    await expect(service.preview(MEMBER_ID, FEES)).rejects.toThrow(ValidationError);
    expect((await service.register(MEMBER_ID, { concepts: [FEES[0]!], method: 'cash' }, ACTOR)).total).toBeGreaterThan(0);
    expect((await service.account(MEMBER_ID)).owed).toEqual([]);
  });

  it('does not refund or reopen a month that was already paid', async () => {
    const { scholarships, total, service } = await setup({ memberships });
    const paid = await service.register(MEMBER_ID, { concepts: FEES, method: 'cash' }, ACTOR);
    await scholarships.grant(MEMBER_ID, { typeId: total.id, from: OCTOBER }, ACTOR);
    expect((await service.history(MEMBER_ID)).map(({ id, total: amount }) => [id, amount])).toEqual([[paid.id, paid.total]]);
  });

  it('gives a new scholar a receipt for nothing, which is what makes them enrolled', async () => {
    const { scholarships, total, service } = await setup({ memberships });
    await scholarships.grant(MEMBER_ID, { typeId: total.id, from: OCTOBER }, ACTOR);
    const concepts: ChargeConcept[] = [{ kind: 'enrollment' }, ...FEES];
    const payment = await service.register(MEMBER_ID, { concepts, method: 'cash', registration: {} }, ACTOR);
    expect(payment.total).toBe(0);
    expect(payment.lines.map(({ scholarship }) => scholarship)).toEqual(['Beca total', 'Beca total', 'Beca total']);
    expect((await service.account(MEMBER_ID)).enrollmentAvailable).toBe(false);
  });

  it('prices the enrollment of a scholar before they exist, without offering classes', async () => {
    const { total, half, service, scholarships } = await setup({ now: () => new Date('2026-10-30T15:00:00Z') });
    expect(await service.previewEnrollment(['basket'], undefined, await scholarships.benefitForNewMember(total.id))).toMatchObject({ total: 0 });
    const preview = await service.previewEnrollment(['basket'], undefined, await scholarships.benefitForNewMember(half.id));
    expect(preview.lines.find(({ kind }) => kind === 'activityFee')?.amount).toBe(0);
    expect(preview).not.toHaveProperty('classPrice');
  });
});

describe('a member who was deregistered', () => {
  // Memberships since August: with the default threshold the unpaid months deregister the member by November.
  const options = { withDeregistrations: true, memberships: [membership('basket', '2026-01-01')], now: () => new Date('2026-12-20T15:00:00Z') };

  it('goes back to active when the scholarship covers the debt that deregistered them', async () => {
    const { scholarships, total, service, deregistrations } = await setup(options);
    await deregistrations!.evaluate();
    expect((await service.account(MEMBER_ID)).standing).toBe('deregistered');
    await scholarships.grant(MEMBER_ID, { typeId: total.id, from: '2026-01', through: null }, ACTOR);
    expect((await service.account(MEMBER_ID)).standing).toBe('up_to_date');
    expect(await deregistrations!.list()).toEqual([]);
  });

  it('stays deregistered when the scholarship does not reach that debt', async () => {
    const { scholarships, total, service, deregistrations } = await setup(options);
    await deregistrations!.evaluate();
    const before = await deregistrations!.list();
    await scholarships.grant(MEMBER_ID, { typeId: total.id, from: '2026-12' }, ACTOR);
    expect((await service.account(MEMBER_ID)).standing).toBe('deregistered');
    expect(await deregistrations!.list()).toEqual(before);
  });

  it('is deregistered again when that scholarship is annulled', async () => {
    const { scholarships, total, service, deregistrations } = await setup(options);
    const { id } = await scholarships.grant(MEMBER_ID, { typeId: total.id, from: '2026-01', through: null }, ACTOR);
    await deregistrations!.evaluate();
    expect(await deregistrations!.list()).toEqual([]);
    await scholarships.annul(id, ACTOR);
    expect((await service.account(MEMBER_ID)).standing).toBe('deregistered');
  });
});
