import { describe, expect, it, vi } from 'vitest';
import { createDeregistrationService } from '../../src/modules/payments/deregistration.service.js';
import { createPgDeregistrationRepository } from '../../src/modules/payments/pg-deregistration.repository.js';
import type { ChargeConcept } from '../../src/modules/payments/charge.types.js';
import { createAccountStandingSource } from '../../src/modules/reports/standing.source.js';
import { ConflictError } from '../../src/shared/errors.js';
import { ACTOR, MEMBER_ID, createTestContext, membership, type FakeMember } from './payment.helpers.js';

// A deactivation, by a secretary ("Dar de baja") or by the daily check, ends what the member owed: it stays written down
// and is never collected. The member comes back paying the enrollment and the month's fees.
const enrollment: ChargeConcept = { kind: 'enrollment' };
const month = (period: string): ChargeConcept[] => [
  { kind: 'socialFee', period },
  { kind: 'activityFee', period, disciplineId: 'basket' },
];

/** A member who enrolled and paid in September 2026; the clock then moves to `today`. */
async function setup(today = '2026-11-28') {
  let clock = new Date('2026-09-05T15:00:00Z');
  const member: FakeMember & { deactivation?: { date: string; reason: string } } = { id: MEMBER_ID, status: 'active' };
  const ctx = await createTestContext({ now: () => clock, members: [member], memberships: [membership('basket', '2026-09-01')], withDeregistrations: true });
  await ctx.service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment, ...month('2026-09')], registration: {} }, ACTOR);
  const setDay = (iso: string) => void (clock = new Date(`${iso}T15:00:00Z`));
  setDay(today);
  const deregistrations = ctx.deregistrations!;
  return {
    ...ctx,
    deregistrations,
    setDay,
    records: createPgDeregistrationRepository(ctx.pool),
    async deactivate(date: string, reason = 'Dejó de venir') {
      Object.assign(member, { status: 'inactive', deactivation: { date, reason } });
      await deregistrations.waiveDebtOf(MEMBER_ID, ACTOR);
    },
    async reactivate(mistake = false) {
      await (mistake ? deregistrations.undoWaiver(MEMBER_ID) : deregistrations.waiveDebtOf(MEMBER_ID, ACTOR));
      member.status = 'active';
      delete member.deactivation;
      await deregistrations.evaluateMember(MEMBER_ID);
    },
    /** What the club did before this rule: the member is inactive and nothing was written down. */
    deactivateWithoutRecord(date: string) {
      Object.assign(member, { status: 'inactive', deactivation: { date, reason: 'Vieja' } });
    },
    account: () => ctx.service.account(MEMBER_ID),
  };
}

const periodsOf = (entries: ReadonlyArray<{ period: string }> | undefined) => [...new Set((entries ?? []).map((entry) => entry.period))];

describe('a member the secretary deactivated', () => {
  it('stops owing at once, and the debt stays written down with its amount', async () => {
    const ctx = await setup();
    const owed = (await ctx.account()).owed.flatMap((entry) => entry.concepts);
    const { total } = await ctx.service.preview(MEMBER_ID, owed);
    await ctx.deactivate('2026-11-28');
    const account = await ctx.account();
    expect(account.owed).toEqual([]);
    expect(account.deactivations).toMatchObject([{ on: '2026-11-28', reason: 'Dejó de venir', total, returnedOn: null }]);
    expect(periodsOf(account.deactivations![0]!.lines)).toEqual(['2026-10', '2026-11']);
  });

  it('comes back months later paying only the enrollment and the month, then owes nothing', async () => {
    const ctx = await setup();
    await ctx.deactivate('2026-11-28');
    ctx.setDay('2027-04-05');
    await ctx.reactivate();
    const back = await ctx.account();
    expect(back).toMatchObject({ standing: 'deregistered', owed: [], enrollmentAvailable: true, reregistration: { period: '2027-04' } });
    const payment = await ctx.service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment, ...month('2027-04')], registration: {} }, ACTOR);
    expect(payment.lines.map((line) => [line.kind, line.period])).toEqual([['enrollment', '2027-04'], ['socialFee', '2027-04'], ['activityFee', '2027-04']]);
    expect(await ctx.account()).toMatchObject({ standing: 'up_to_date', owed: [] });
  });

  it('keeps the old debt in the history after registering again, with the day they came back', async () => {
    const ctx = await setup();
    await ctx.deactivate('2026-11-28');
    ctx.setDay('2027-04-05');
    await ctx.reactivate();
    await ctx.service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment, ...month('2027-04')], registration: {} }, ACTOR);
    const { deactivations } = await ctx.account();
    expect(deactivations).toMatchObject([{ on: '2026-11-28', returnedOn: '2027-04-05' }]);
    expect(periodsOf(deactivations![0]!.lines)).toEqual(['2026-10', '2026-11']);
  });

  it('owes from the month they came back, never the months away', async () => {
    const ctx = await setup();
    await ctx.deactivate('2026-11-28');
    ctx.setDay('2027-04-05');
    await ctx.reactivate();
    await ctx.service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment, ...month('2027-04')], registration: {} }, ACTOR);
    ctx.setDay('2027-05-20');
    expect(periodsOf((await ctx.account()).owed)).toEqual(['2027-05']);
  });

  it('pays the month they come back in, even when it is the month they left', async () => {
    const ctx = await setup('2026-10-05');
    await ctx.deactivate('2026-10-05');
    ctx.setDay('2026-10-20');
    await ctx.reactivate();
    expect((await ctx.account()).reregistration?.period).toBe('2026-10');
    await ctx.service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment, ...month('2026-10')], registration: {} }, ACTOR);
    expect(await ctx.account()).toMatchObject({ standing: 'up_to_date', owed: [] });
  });

  it('pays only the enrollment when that month was already paid', async () => {
    const ctx = await setup('2026-10-05');
    await ctx.service.register(MEMBER_ID, { method: 'cash', concepts: month('2026-10') }, ACTOR);
    await ctx.deactivate('2026-10-06');
    await ctx.reactivate();
    const account = await ctx.account();
    expect(account).toMatchObject({ standing: 'deregistered', owed: [], enrollmentAvailable: true, deactivations: [{ total: 0, lines: [] }] });
    expect(account.reregistration).toBeUndefined();
    await ctx.service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment], registration: {} }, ACTOR);
    expect(await ctx.account()).toMatchObject({ standing: 'up_to_date', owed: [] });
  });

  it('writes down only the months until the debt froze, even if no check had recorded it', async () => {
    const ctx = await setup('2027-03-20');
    await ctx.deactivate('2027-03-20');
    const [record] = await ctx.records.list();
    expect(record).toMatchObject({ deregisteredOn: '2026-11-11', frozenThrough: '2026-11', waiver: { openedRecord: false } });
    expect(periodsOf(record!.waiver!.lines)).toEqual(['2026-10', '2026-11']);
  });

  it('writes the debt down on reactivating when the member left before this rule, priced as of that day', async () => {
    const ctx = await setup('2026-10-20');
    ctx.deactivateWithoutRecord('2026-10-20');
    ctx.setDay('2027-04-05');
    await ctx.reactivate();
    expect(await ctx.account()).toMatchObject({ owed: [], enrollmentAvailable: true, deactivations: [{ on: '2026-10-20', reason: 'Vieja' }] });
    expect(periodsOf((await ctx.account()).deactivations![0]!.lines)).toEqual(['2026-10']);
  });

  it('changes nothing when it is written down twice', async () => {
    const ctx = await setup();
    await ctx.deactivate('2026-11-28');
    const before = await ctx.records.list();
    ctx.setDay('2027-01-15');
    await ctx.deregistrations.waiveDebtOf(MEMBER_ID, 'someone-else');
    expect(await ctx.records.list()).toEqual(before);
  });

  it('is not up to date in the months they left unpaid', async () => {
    const ctx = await setup();
    await ctx.deactivate('2026-11-28');
    ctx.setDay('2027-04-05');
    await ctx.reactivate();
    await ctx.service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment, ...month('2027-04')], registration: {} }, ACTOR);
    const standing = createAccountStandingSource({ members: { list: async () => ctx.members }, memberships: { list: async () => ctx.memberships }, payments: ctx.repository, pricing: ctx.pricing, deregistrations: ctx.records });
    expect((await standing.upToDate('2026-09')).has(MEMBER_ID)).toBe(true);
    expect((await standing.upToDate('2026-10')).has(MEMBER_ID)).toBe(false);
    expect((await standing.upToDate('2027-04')).has(MEMBER_ID)).toBe(true);
  });
});

describe('a deactivation made by mistake', () => {
  it('leaves the debt and the enrollment as they were, with nothing in the history', async () => {
    const ctx = await setup('2026-10-20');
    const before = await ctx.account();
    await ctx.deactivate('2026-10-20');
    await ctx.reactivate(true);
    expect(await ctx.account()).toEqual(before);
    expect(await ctx.records.list()).toEqual([]);
  });

  it('keeps the deregistration the unpaid months had already recorded', async () => {
    const ctx = await setup();
    await ctx.deregistrations.evaluate();
    const before = await ctx.records.list();
    await ctx.deactivate('2026-11-28');
    await ctx.reactivate(true);
    expect(await ctx.records.list()).toEqual([{ ...before[0], keptActive: true }]);
    expect(periodsOf((await ctx.account()).owed)).toEqual(['2026-10', '2026-11']);
  });
});

describe('the daily check deactivating the members who reach the limit', () => {
  /** The service as the server wires it: the members module makes the member inactive and calls back for the debt. */
  async function withAutomatic(today: string) {
    const ctx = await setup(today);
    const member = ctx.members[0]! as FakeMember & { deactivation?: { date: string; reason: string } };
    const deactivate = vi.fn(async (memberId: string, deactivation: { date: string; reason: string }) => {
      Object.assign(member, { status: 'inactive', deactivation });
      await ctx.deregistrations.waiveDebtOf(memberId, 'system');
    });
    const daily = createDeregistrationService({
      repository: ctx.records,
      members: { list: async () => ctx.members },
      memberships: { list: async () => ctx.memberships },
      payments: ctx.repository,
      pricing: ctx.pricing,
      deactivate,
      now: () => new Date(`${today}T15:00:00Z`),
    });
    const check = async () => {
      await daily.evaluate();
      return daily.deactivateUnpaid();
    };
    return { ...ctx, member, deactivate, check };
  }

  it('leaves alone a member below the limit', async () => {
    const ctx = await withAutomatic('2026-11-05');
    expect(await ctx.check()).toEqual({ deactivated: [] });
    expect(ctx.member.status).toBe('active');
  });

  it('deactivates as of the day the limit was reached, ending the debt of the frozen months', async () => {
    const ctx = await withAutomatic('2027-02-20');
    expect(await ctx.check()).toEqual({ deactivated: [MEMBER_ID] });
    expect(ctx.member).toMatchObject({ status: 'inactive', deactivation: { date: '2026-11-11', reason: 'Falta de pago (baja automática)' } });
    const account = await ctx.account();
    expect(account.owed).toEqual([]);
    expect(periodsOf(account.deactivations![0]!.lines)).toEqual(['2026-10', '2026-11']);
    expect(await ctx.check()).toEqual({ deactivated: [] });
  });

  it('does not deactivate again a member who came back and has not paid yet', async () => {
    const ctx = await withAutomatic('2027-02-20');
    await ctx.check();
    await ctx.reactivate();
    expect(await ctx.check()).toEqual({ deactivated: [] });
    expect(await ctx.account()).toMatchObject({ owed: [], enrollmentAvailable: true, reregistration: { period: '2027-02' } });
  });

  it('respects a secretary who undid it: the member stays active and owes the debt again', async () => {
    const ctx = await withAutomatic('2027-02-20');
    await ctx.check();
    await ctx.reactivate(true);
    expect(await ctx.check()).toEqual({ deactivated: [] });
    expect(ctx.member.status).toBe('active');
    expect(periodsOf((await ctx.account()).owed)).toEqual(['2026-10', '2026-11']);
  });

  it('logs a member it could not deactivate, and tries again on the next check', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const ctx = await withAutomatic('2027-02-20');
    ctx.deactivate.mockRejectedValueOnce(new Error('database down'));
    expect(await ctx.check()).toEqual({ deactivated: [] });
    expect(error).toHaveBeenCalled();
    error.mockRestore();
    expect(await ctx.check()).toEqual({ deactivated: [MEMBER_ID] });
  });
});

describe('a member the unpaid months deregistered, before the check or kept active by a secretary', () => {
  it('still has to pay the old debt before registering again', async () => {
    const ctx = await setup('2027-04-05');
    await ctx.deregistrations.evaluate();
    const account = await ctx.account();
    expect(account).toMatchObject({ standing: 'deregistered', enrollmentAvailable: false });
    expect(periodsOf(account.owed)).toEqual(['2026-10', '2026-11']);
    expect(account.deactivations).toBeUndefined();
    await expect(ctx.service.register(MEMBER_ID, { method: 'cash', concepts: [enrollment], registration: {} }, ACTOR)).rejects.toBeInstanceOf(ConflictError);
  });
});
