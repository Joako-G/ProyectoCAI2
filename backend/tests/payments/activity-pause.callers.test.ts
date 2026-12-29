import { describe, expect, it } from 'vitest';
import { createAccessService, type AccessMember } from '../../src/modules/access/access.service.js';
import { createMemberSummaryService } from '../../src/modules/members/member-summary.service.js';
import type { Membership } from '../../src/modules/memberships/membership.types.js';
import { createNoticeService, type NoticeMember } from '../../src/modules/notices/notice.service.js';
import { createWaMeSender } from '../../src/modules/notices/notice.sender.js';
import { owedConcepts } from '../../src/modules/payments/account.js';
import type { ActivityPause } from '../../src/modules/payments/activity-pause.types.js';
import type { Payment } from '../../src/modules/payments/payment.types.js';
import type { PricingConfig } from '../../src/modules/payments/pricing-config.types.js';
import { DEFAULT_CLASS_PASS_RULE, DEFAULT_PRORATION_RULE, DEFAULT_SURCHARGE_TIERS, DEFAULT_TARIFF } from '../../src/modules/payments/pricing.js';

// Every caller that derives what a member owes honours the marks, so the owed list is the same everywhere.

/** 2026-11-01 in the club time zone: October is due, November is not yet. */
const TODAY = new Date('2026-11-01T15:00:00Z');
const config: PricingConfig = { tariffs: [DEFAULT_TARIFF], surchargeTiers: [...DEFAULT_SURCHARGE_TIERS], prorationRule: DEFAULT_PRORATION_RULE, classPassRule: DEFAULT_CLASS_PASS_RULE, deregistrationThreshold: 2 };

const history: Membership[] = [
  { id: 'm1-basket', memberId: 'm1', disciplineId: 'basket', startDate: '2026-10-01', status: 'active', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
];

const pause = (overrides: Partial<ActivityPause> = {}): ActivityPause => ({
  id: 'pause-1',
  memberId: 'm1',
  disciplineId: 'basket',
  period: '2026-10',
  markedBy: 'user',
  markedAt: '2026-10-20T15:00:00.000Z',
  ...overrides,
});

// October's social fee and November in full are paid; October's basket fee is the only thing owed.
const paid: Payment = {
  id: 'pay-1',
  receiptNumber: 1,
  memberId: 'm1',
  method: 'cash',
  paymentDate: '2026-11-01',
  lines: [
    { kind: 'socialFee', period: '2026-10', amount: 20000 },
    { kind: 'socialFee', period: '2026-11', amount: 20000 },
    { kind: 'activityFee', period: '2026-11', disciplineId: 'basket', amount: 20000 },
  ],
  total: 60000,
  createdBy: 'user',
  createdAt: '2026-11-01T15:00:00.000Z',
};

describe('owedConcepts with marks', () => {
  const input = { member: { id: 'm1', status: 'active' as const }, memberships: history, payments: [] as Payment[], firstPeriod: '2026-10', asOf: '2026-11-01' };

  it('skips only the marked discipline and month, and never the social fee', () => {
    const owed = owedConcepts({ ...input, activityPauses: [pause()] });
    expect(owed.map((entry) => [entry.period, entry.concepts.map((concept) => concept.kind)])).toEqual([
      ['2026-10', ['socialFee']],
      ['2026-11', ['socialFee', 'activityFee']],
    ]);
  });

  it('ignores marks of another member, another discipline or another month', () => {
    const others = [pause({ memberId: 'm2' }), pause({ disciplineId: 'volley' }), pause({ period: '2026-11' })];
    const owed = owedConcepts({ ...input, activityPauses: others });
    expect(owed.find((entry) => entry.period === '2026-10')?.concepts).toHaveLength(2);
    expect(owed.find((entry) => entry.period === '2026-11')?.concepts).toHaveLength(1);
  });

  it('is unchanged without marks', () => {
    expect(owedConcepts({ ...input, activityPauses: [] })).toEqual(owedConcepts(input));
  });
});

describe('access check', () => {
  const member: AccessMember = { id: 'm1', memberNumber: 'N-1', firstName: 'Ana', lastName: 'Prueba', dni: '30111222', status: 'active' };
  const service = (marks?: ActivityPause[]) =>
    createAccessService({
      members: { list: async () => [member] },
      memberships: { list: async () => history },
      payments: { list: async () => [paid] },
      pricing: { get: async () => config },
      ...(marks ? { activityPauses: { list: async () => marks } } : {}),
      now: () => TODAY,
    });

  it('lets a member in whose only unpaid fee is the marked one', async () => {
    expect(await service().check('30111222')).toMatchObject({ result: 'yellow', reason: 'debtor', member: { unpaidPeriodCount: 1 } });
    expect(await service([pause()]).check('30111222')).toMatchObject({ result: 'green', reason: 'up_to_date', member: { unpaidPeriodCount: 0 } });
  });
});

describe('debt notices', () => {
  const member: NoticeMember = { id: 'm1', memberNumber: 'N-1', firstName: 'Ana', lastName: 'Prueba', whatsapp: '3815550101', status: 'active', birthDate: '1990-01-01' };
  const service = (marks?: ActivityPause[]) =>
    createNoticeService({
      members: { list: async () => [member] },
      memberships: { list: async () => history },
      payments: { list: async () => [paid] },
      pricing: { get: async () => config },
      ...(marks ? { activityPauses: { list: async () => marks } } : {}),
      disciplines: { findByIds: async () => [] },
      sender: createWaMeSender(),
      now: () => TODAY,
    });

  it('leaves out a member who owes nothing once the fee is marked', async () => {
    expect((await service().debtNotices()).rows).toEqual([expect.objectContaining({ memberId: 'm1', unpaidPeriodCount: 1 })]);
    expect((await service([pause()]).debtNotices()).rows).toEqual([]);
  });
});

describe('member summary', () => {
  const service = (marks?: ActivityPause[]) =>
    createMemberSummaryService({
      members: { list: async () => [{ id: 'm1', status: 'active' as const }] },
      memberships: { list: async () => history },
      payments: { list: async () => [paid] },
      pricing: { get: async () => config },
      ...(marks ? { activityPauses: { list: async () => marks } } : {}),
      now: () => TODAY,
    });

  it('counts the member as up to date once the fee is marked', async () => {
    expect(await service().summary()).toMatchObject({ upToDate: 0, debtors: 1 });
    expect(await service([pause()]).summary()).toMatchObject({ upToDate: 1, debtors: 0 });
  });
});
