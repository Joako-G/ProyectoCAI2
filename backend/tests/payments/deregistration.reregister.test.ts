import { afterEach, describe, expect, it } from 'vitest';
import type { Membership } from '../../src/modules/memberships/membership.types.js';
import type { ChargeConcept } from '../../src/modules/payments/charge.types.js';
import { createJsonDeregistrationRepository } from '../../src/modules/payments/json-deregistration.repository.js';
import { ConflictError, ValidationError } from '../../src/shared/errors.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { noAudit } from '../audit/helpers.js';
import { ACTOR, MEMBER_ID, createTestContext, membership } from './payment.helpers.js';

const enrollment: ChargeConcept = { kind: 'enrollment' };
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

// The clock moves between steps. It starts on 2026-11-28: September and October are past, November is due.
let clock = new Date('2026-11-28T15:00:00Z');
const setDay = (iso: string) => {
  clock = new Date(`${iso}T15:00:00Z`);
};

async function context(options: { memberships?: Membership[] } = {}) {
  setDay('2026-11-28');
  const created = await createTestContext({
    now: () => clock,
    memberships: options.memberships ?? [membership('basket', '2026-09-01')],
    withDeregistrations: true,
  });
  cleanups.push(created.cleanup);
  return { ...created, deregistrations: created.deregistrations! };
}

type Context = Awaited<ReturnType<typeof context>>;

const monthConcepts = (period: string): ChargeConcept[] => [
  { kind: 'socialFee', period },
  { kind: 'activityFee', period, disciplineId: 'basket' },
];

const payMonth = (service: Context['service'], period: string) =>
  service.register(MEMBER_ID, { method: 'cash', concepts: monthConcepts(period) }, ACTOR);

const reRegister = (service: Context['service'], period: string, extra: { requestId?: string } = {}) =>
  service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment, ...monthConcepts(period)], registration: {}, ...extra }, ACTOR);

/** Deregistered on 2026-10-11 (frozen at October), with both old months still unpaid. */
async function frozen() {
  const ctx = await context();
  await ctx.deregistrations.evaluate();
  return ctx;
}

/** The old debt paid, the record still open: the member may now register again. */
async function frozenAndPaid() {
  const ctx = await frozen();
  await payMonth(ctx.service, '2026-09');
  await payMonth(ctx.service, '2026-10');
  return ctx;
}

describe('the deregistration repository close', () => {
  async function repository() {
    const dir = await mkdtemp(join(tmpdir(), 'dereg-close-'));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    return createJsonDeregistrationRepository(join(dir, 'deregistrations.json'));
  }
  const record = { memberId: 'm-1', deregisteredOn: '2026-10-11', frozenThrough: '2026-10', recordedAt: '2026-11-28T15:00:00.000Z', closedOn: null };

  it('sets closedOn on the open record and reports it', async () => {
    const repo = await repository();
    await repo.openIfAbsent(record);
    expect(await repo.close('m-1', '2026-11-28')).toBe(true);
    expect(await repo.list()).toEqual([{ ...record, closedOn: '2026-11-28' }]);
  });

  it('does nothing and reports false when the member has no open record', async () => {
    const repo = await repository();
    expect(await repo.close('m-1', '2026-11-28')).toBe(false);
    await repo.openIfAbsent(record);
    await repo.close('m-1', '2026-11-28');
    expect(await repo.close('m-1', '2026-12-01')).toBe(false);
    expect((await repo.list())[0]?.closedOn).toBe('2026-11-28');
  });

  it('refuses a close date that is not a date, without touching the record', async () => {
    const repo = await repository();
    await repo.openIfAbsent(record);
    await expect(repo.close('m-1', 'tomorrow')).rejects.toThrow();
    expect((await repo.list())[0]?.closedOn).toBeNull();
  });

  it('closes only the open record of the member and leaves other members alone', async () => {
    const repo = await repository();
    await repo.openIfAbsent(record);
    await repo.openIfAbsent({ ...record, memberId: 'm-2' });
    await repo.close('m-1', '2026-11-28');
    expect((await repo.list()).map((entry) => entry.closedOn)).toEqual(['2026-11-28', null]);
  });
});

describe('re-registering is refused while the old debt remains', () => {
  it('answers a ConflictError to register and to preview, and writes nothing', async () => {
    const { service, repository } = await frozen();
    await payMonth(service, '2026-09');
    const before = (await repository.list()).length;
    const attempt = service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment], registration: {} }, ACTOR);
    await expect(attempt).rejects.toBeInstanceOf(ConflictError);
    await expect(attempt).rejects.toThrow('Pay the previous debt first');
    await expect(service.preview(MEMBER_ID, [enrollment], { registration: {} })).rejects.toBeInstanceOf(ConflictError);
    expect(await repository.list()).toHaveLength(before);
  });

  it('keeps enrollment unavailable until every old month is paid, then offers it', async () => {
    const { service } = await frozen();
    // A member who never paid is a first-time member: the enrollment is theirs while nothing was paid.
    expect((await service.account(MEMBER_ID)).enrollmentAvailable).toBe(true);
    await payMonth(service, '2026-09');
    expect((await service.account(MEMBER_ID)).enrollmentAvailable).toBe(false);
    await payMonth(service, '2026-10');
    const account = await service.account(MEMBER_ID);
    expect(account.enrollmentAvailable).toBe(true);
    expect(account.standing).toBe('deregistered');
  });

  it('offers the re-registration month, and only once the old debt is paid', async () => {
    const { service } = await frozen();
    expect((await service.account(MEMBER_ID)).reregistration).toBeUndefined();
    await payMonth(service, '2026-09');
    await payMonth(service, '2026-10');
    const account = await service.account(MEMBER_ID);
    expect(account.reregistration?.period).toBe('2026-11');
    expect(account.reregistration?.concepts.map((concept) => concept.kind)).toEqual(['socialFee', 'activityFee']);
    expect(account.owed).toEqual([]);
  });

  it('does not stop a member who never paid anything (unchanged first-time path)', async () => {
    const { service, deregistrations } = await context();
    await deregistrations.evaluate();
    const payment = await service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment], registration: {} }, ACTOR);
    expect(payment.lines.map((line) => line.kind)).toEqual(['enrollment']);
    // The old months are still owed, so the record is not closed by it.
    expect((await deregistrations.list())[0]?.closedOn).toBeNull();
  });
});

describe('re-registering after paying the old debt', () => {
  it('charges enrollment plus the re-registration month as a first-time member, prorated after the 15th', async () => {
    const { service } = await frozenAndPaid();
    const payment = await reRegister(service, '2026-11');
    // 20,000 enrollment + 20,000 social + 10,000 activity (half after the 15th), the enrollment month never surcharged.
    expect(payment.lines.map((line) => line.kind)).toEqual(['enrollment', 'socialFee', 'activityFee']);
    expect(payment.total).toBe(50_000);
    expect(payment.registration).toBeDefined();
  });

  it('charges the activity in full before the 16th', async () => {
    const ctx = await context();
    setDay('2026-11-12');
    await ctx.deregistrations.evaluate();
    await payMonth(ctx.service, '2026-09');
    await payMonth(ctx.service, '2026-10');
    const payment = await reRegister(ctx.service, '2026-11');
    expect(payment.total).toBe(60_000);
  });

  it('previews the same charge it then registers', async () => {
    const { service } = await frozenAndPaid();
    const preview = await service.preview(MEMBER_ID, [enrollment, ...monthConcepts('2026-11')], { registration: {} });
    expect(preview.total).toBe(50_000);
  });

  it('closes the record on the registration date and leaves the member up to date', async () => {
    const { service, deregistrations } = await frozenAndPaid();
    await reRegister(service, '2026-11');
    expect(await deregistrations.list()).toMatchObject([{ memberId: MEMBER_ID, deregisteredOn: '2026-10-11', closedOn: '2026-11-28' }]);
    const account = await service.account(MEMBER_ID);
    expect(account.standing).toBe('up_to_date');
    expect(account.owed).toEqual([]);
    expect(account.enrollmentAvailable).toBe(false);
    expect(account.reregistration).toBeUndefined();
  });

  it('keeps the whole history, old debt payments included', async () => {
    const { service } = await frozenAndPaid();
    await reRegister(service, '2026-11');
    expect((await service.history(MEMBER_ID)).map((payment) => payment.receiptNumber)).toEqual([1, 2, 3]);
  });

  it('does not close the record when the payment is refused', async () => {
    const { service, deregistrations, repository } = await frozenAndPaid();
    const attempt = service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment, ...monthConcepts('2026-12')], registration: {} }, ACTOR);
    await expect(attempt).rejects.toBeInstanceOf(ValidationError);
    expect((await deregistrations.list())[0]?.closedOn).toBeNull();
    expect(await repository.list()).toHaveLength(2);
  });

  it('settles a registration whose closing failed when the same request is repeated', async () => {
    const ctx = await frozenAndPaid();
    let failures = 1;
    const flaky = {
      list: () => ctx.deregistrations.list(),
      evaluateMember: (memberId: string) => ctx.deregistrations.evaluateMember(memberId),
      close: async (memberId: string, closedOn: string) => {
        if (failures-- > 0) throw new Error('disk full');
        return ctx.deregistrations.close(memberId, closedOn);
      },
    };
    const { createPaymentService } = await import('../../src/modules/payments/payment.service.js');
    const service = createPaymentService({
      deregistrations: flaky,
      audit: noAudit,
      repository: ctx.repository,
      now: () => clock,
      pricing: ctx.pricing,
      members: { getById: async (id) => ctx.members.find((member) => member.id === id)! },
      memberships: { list: async () => ctx.memberships },
    });
    const requestId = 'req-reregister-1';
    await expect(reRegister(service, '2026-11', { requestId })).rejects.toThrow('disk full');
    expect((await ctx.deregistrations.list())[0]?.closedOn).toBeNull();
    expect(await ctx.repository.list()).toHaveLength(3);

    const replay = await reRegister(service, '2026-11', { requestId });
    expect(replay.receiptNumber).toBe(3);
    expect(await ctx.repository.list()).toHaveLength(3);
    expect((await ctx.deregistrations.list())[0]?.closedOn).toBe('2026-11-28');
  });
});

describe('the months spent deregistered are never owed', () => {
  async function reRegisteredInJanuary() {
    const ctx = await frozen();
    setDay('2027-01-20');
    await payMonth(ctx.service, '2026-09');
    await payMonth(ctx.service, '2026-10');
    await reRegister(ctx.service, '2027-01');
    return ctx;
  }

  it('does not owe November or December after registering again in January', async () => {
    const { service } = await reRegisteredInJanuary();
    const account = await service.account(MEMBER_ID);
    expect(account.owed).toEqual([]);
    expect(account.standing).toBe('up_to_date');
  });

  it('is not recorded again by the daily evaluation because of the gap', async () => {
    const { deregistrations } = await reRegisteredInJanuary();
    expect((await deregistrations.evaluate()).recorded).toEqual([]);
    expect(await deregistrations.list()).toHaveLength(1);
  });

  it('owes the months after the re-registration like any other member', async () => {
    const { service } = await reRegisteredInJanuary();
    setDay('2027-02-12');
    expect((await service.account(MEMBER_ID)).owed.map((entry) => entry.period)).toEqual(['2027-02']);
  });

  it('is deregistered a second time later with a new record, and must pay that debt first', async () => {
    const { service, deregistrations } = await reRegisteredInJanuary();
    setDay('2027-03-12');
    expect((await deregistrations.evaluate()).recorded).toMatchObject([{ memberId: MEMBER_ID, deregisteredOn: '2027-03-11', frozenThrough: '2027-03' }]);
    const records = await deregistrations.list();
    expect(records.map((record) => record.closedOn)).toEqual(['2027-01-20', null]);

    const account = await service.account(MEMBER_ID);
    expect(account.standing).toBe('deregistered');
    expect(account.owed.map((entry) => entry.period)).toEqual(['2027-02', '2027-03']);
    expect(account.enrollmentAvailable).toBe(false);
    await expect(reRegister(service, '2027-03')).rejects.toBeInstanceOf(ConflictError);

    await payMonth(service, '2027-02');
    await payMonth(service, '2027-03');
    expect((await service.account(MEMBER_ID)).enrollmentAvailable).toBe(true);
    // March was settled with the old debt, so the registration is the enrollment alone.
    await service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment], registration: {} }, ACTOR);
    expect((await deregistrations.list()).map((record) => record.closedOn)).toEqual(['2027-01-20', '2027-03-12']);
  });
});

describe('annulling a re-registration payment', () => {
  it('is refused, so a closed record never describes a member who did not re-register', async () => {
    const { service, deregistrations } = await frozenAndPaid();
    const payment = await reRegister(service, '2026-11');
    const attempt = service.annul(payment.id, 'wrong member', ACTOR);
    await expect(attempt).rejects.toBeInstanceOf(ConflictError);
    await expect(attempt).rejects.toThrow('re-registration');
    expect((await service.getReceipt(payment.id)).annulment).toBeUndefined();
    expect((await deregistrations.list())[0]?.closedOn).toBe('2026-11-28');
  });

  it('still allows annulling an old-debt payment made before re-registering', async () => {
    const { service } = await frozen();
    const payment = await payMonth(service, '2026-09');
    const annulled = await service.annul(payment.id, 'entered by mistake', ACTOR);
    expect(annulled.annulment).toBeDefined();
  });

  it('still allows annulling the first registration of a member who never deregistered', async () => {
    const ctx = await context({ memberships: [membership('basket', '2026-11-01')] });
    const first = await ctx.service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment, ...monthConcepts('2026-11')], registration: {} }, ACTOR);
    expect((await ctx.service.annul(first.id, 'wrong member', ACTOR)).annulment).toBeDefined();
  });
});
