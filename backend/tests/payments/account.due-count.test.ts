import { afterEach, describe, expect, it } from 'vitest';
import type { ChargeConcept } from '../../src/modules/payments/charge.types.js';
import { ACTOR, MEMBER_ID, createTestContext, membership } from './payment.helpers.js';

// The account tells the months already due (they count toward the standing) from the one about to fall due.

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

const at = (iso: string) => () => new Date(`${iso}T15:00:00Z`);

async function context(day: string, options: { withDeregistrations?: boolean; since?: string } = {}) {
  const created = await createTestContext({
    now: at(day),
    memberships: [membership('basket', options.since ?? '2026-10-01')],
    ...(options.withDeregistrations ? { withDeregistrations: true } : {}),
  });
  cleanups.push(created.cleanup);
  return created;
}

describe('account due count and upcoming month', () => {
  it('counts October as due and November as upcoming (due on the 11th) on 2026-11-05', async () => {
    const { service } = await context('2026-11-05');
    const account = await service.account(MEMBER_ID);
    expect(account.unpaidPeriodCount).toBe(2);
    expect(account.dueMonthCount).toBe(1);
    expect(account.upcoming).toEqual({ period: '2026-11', dueDate: '2026-11-11' });
  });

  it('counts both months as due and no upcoming one on 2026-11-11', async () => {
    const { service } = await context('2026-11-11');
    const account = await service.account(MEMBER_ID);
    expect(account.dueMonthCount).toBe(2);
    expect(account.upcoming).toBeNull();
  });

  it('is 0 and null when nothing is owed', async () => {
    const { service } = await context('2026-11-05');
    const concepts: ChargeConcept[] = ['2026-10', '2026-11'].flatMap((period) => [
      { kind: 'socialFee' as const, period },
      { kind: 'activityFee' as const, period, disciplineId: 'basket' },
    ]);
    await service.register(MEMBER_ID, { method: 'cash', concepts }, ACTOR);
    const account = await service.account(MEMBER_ID);
    expect(account.dueMonthCount).toBe(0);
    expect(account.upcoming).toBeNull();
  });

  it('shows only the upcoming month when October is paid', async () => {
    const { service } = await context('2026-11-05');
    await service.register(MEMBER_ID, { method: 'cash', concepts: [{ kind: 'socialFee', period: '2026-10' }, { kind: 'activityFee', period: '2026-10', disciplineId: 'basket' }] }, ACTOR);
    const account = await service.account(MEMBER_ID);
    expect(account.standing).toBe('up_to_date');
    expect(account.dueMonthCount).toBe(0);
    expect(account.upcoming).toEqual({ period: '2026-11', dueDate: '2026-11-11' });
  });

  it('counts months, not concepts', async () => {
    const { service } = await context('2026-11-05');
    const account = await service.account(MEMBER_ID);
    expect(account.owed[0]!.concepts.length).toBeGreaterThan(1);
    expect(account.dueMonthCount).toBe(1);
  });

  it('counts only the frozen due months for a deregistered member, with no upcoming one', async () => {
    const { service, deregistrations } = await context('2026-11-28', { withDeregistrations: true, since: '2026-09-01' });
    await deregistrations!.evaluate();
    const account = await service.account(MEMBER_ID);
    expect(account.standing).toBe('deregistered');
    expect(account.dueMonthCount).toBe(2);
    expect(account.upcoming).toBeNull();
  });

  it('still counts a month paused without activity while its social fee is owed', async () => {
    const { service, activityPauses } = await context('2026-11-05');
    await activityPauses.addIfAbsent({ id: 'p1', memberId: MEMBER_ID, disciplineId: 'basket', period: '2026-10', markedBy: ACTOR, markedAt: '2026-10-20T15:00:00.000Z' });
    const account = await service.account(MEMBER_ID);
    expect(account.owed[0]).toMatchObject({ period: '2026-10', concepts: [{ kind: 'socialFee' }] });
    expect(account.dueMonthCount).toBe(1);
    expect(account.upcoming).toMatchObject({ period: '2026-11' });
  });
});
