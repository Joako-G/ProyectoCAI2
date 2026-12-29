import { describe, expect, it } from 'vitest';
import { createAccessService, type AccessMember } from '../../src/modules/access/access.service.js';
import { createMemberSummaryService } from '../../src/modules/members/member-summary.service.js';
import type { Membership } from '../../src/modules/memberships/membership.types.js';
import { createNoticeService, type NoticeMember } from '../../src/modules/notices/notice.service.js';
import { createWaMeSender } from '../../src/modules/notices/notice.sender.js';
import type { DeregistrationRecord } from '../../src/modules/payments/deregistration.types.js';
import type { Payment } from '../../src/modules/payments/payment.types.js';
import type { PricingConfig } from '../../src/modules/payments/pricing-config.types.js';
import { DEFAULT_CLASS_PASS_RULE, DEFAULT_PRORATION_RULE, DEFAULT_SURCHARGE_TIERS, DEFAULT_TARIFF } from '../../src/modules/payments/pricing.js';

// The callers that read an account (entrance, debt notices, members screen) honour an open deregistration record.

/** 2026-11-01 in the club time zone. */
const TODAY = new Date('2026-11-01T15:00:00Z');
const config: PricingConfig = { tariffs: [DEFAULT_TARIFF], surchargeTiers: [...DEFAULT_SURCHARGE_TIERS], prorationRule: DEFAULT_PRORATION_RULE, classPassRule: DEFAULT_CLASS_PASS_RULE, deregistrationThreshold: 2 };

const open = (frozenThrough: string): DeregistrationRecord => ({ memberId: 'gone', deregisteredOn: `${frozenThrough}-11`, frozenThrough, recordedAt: '2026-11-01T10:00:00.000Z', closedOn: null });
const closed = (frozenThrough: string): DeregistrationRecord => ({ ...open(frozenThrough), closedOn: '2026-10-20' });

const history: Membership[] = [
  { id: 'gone-basket', memberId: 'gone', disciplineId: 'basket', startDate: '2026-06-01', status: 'active', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
];

function paidMonths(...periods: string[]): Payment {
  const lines = periods.flatMap((period) => [
    { kind: 'socialFee' as const, period, amount: 20000 },
    { kind: 'activityFee' as const, period, disciplineId: 'basket', amount: 20000 },
  ]);
  return { id: 'pay-gone', receiptNumber: 1, memberId: 'gone', method: 'cash', paymentDate: '2026-11-01', lines, total: 40000 * periods.length, createdBy: 'user', createdAt: '2026-11-01T15:00:00.000Z' };
}

const OLD_MONTHS = ['2026-06', '2026-07', '2026-08'];

describe('access check with a frozen debt', () => {
  const gone: AccessMember = { id: 'gone', memberNumber: 'N-gone', firstName: 'gone', lastName: 'Prueba', dni: '30111222', status: 'active' };
  const service = (payments: Payment[], records: DeregistrationRecord[]) =>
    createAccessService({
      members: { list: async () => [gone] },
      memberships: { list: async () => history },
      payments: { list: async () => payments },
      pricing: { get: async () => config },
      deregistrations: { list: async () => records },
      now: () => TODAY,
    });

  it('counts only the months up to the freeze and keeps the member out', async () => {
    expect(await service([], [open('2026-08')]).check('30111222')).toEqual({
      result: 'red',
      reason: 'deregistered',
      member: { memberNumber: 'N-gone', name: 'gone Prueba', unpaidPeriodCount: 3, dueMonthCount: 3, debtSince: '2026-06' },
    });
  });

  it('keeps the member out after every old month is paid, with no debt shown and no paid-through month', async () => {
    const answer = await service([paidMonths(...OLD_MONTHS)], [open('2026-08')]).check('30111222');
    expect(answer).toEqual({ result: 'red', reason: 'deregistered', member: { memberNumber: 'N-gone', name: 'gone Prueba', unpaidPeriodCount: 0, dueMonthCount: 0 } });
  });

  it('derives the standing when the record is absent', async () => {
    expect(await service([], []).check('30111222')).toMatchObject({ reason: 'deregistered', member: { unpaidPeriodCount: 6 } });
  });

  it('owes nothing from before the re-registration once the record is closed', async () => {
    // Closed on 2026-10-20: only October and the (not yet due) November are owed, so the member is a debtor again.
    expect(await service([], [closed('2026-08')]).check('30111222')).toMatchObject({ reason: 'debtor', member: { unpaidPeriodCount: 2, debtSince: '2026-10' } });
  });
});

describe('debtNotices with a frozen debt', () => {
  const gone: NoticeMember = { id: 'gone', memberNumber: 'N-gone', firstName: 'gone', lastName: 'Prueba', whatsapp: '3815550101', status: 'active', birthDate: '1990-01-01' };
  const service = (payments: Payment[], records: DeregistrationRecord[]) =>
    createNoticeService({
      members: { list: async () => [gone] },
      memberships: { list: async () => history },
      payments: { list: async () => payments },
      pricing: { get: async () => config },
      deregistrations: { list: async () => records },
      disciplines: { findByIds: async () => [] },
      sender: createWaMeSender(),
      now: () => TODAY,
    });

  it('notices only the months owed up to the freeze', async () => {
    const { rows } = await service([], [open('2026-08')]).debtNotices();
    expect(rows).toEqual([expect.objectContaining({ memberId: 'gone', standing: 'deregistered', unpaidPeriodCount: 3, total: 120000 })]);
  });

  it('leaves out a frozen member who has paid every old month', async () => {
    expect((await service([paidMonths(...OLD_MONTHS)], [open('2026-08')]).debtNotices()).rows).toEqual([]);
  });
});

describe('member summary with a frozen debt', () => {
  const build = (records: DeregistrationRecord[]) =>
    createMemberSummaryService({
      members: { list: async () => [{ id: 'gone', status: 'active' as const }] },
      memberships: { list: async () => history },
      payments: { list: async () => [paidMonths(...OLD_MONTHS, '2026-09', '2026-10')] },
      pricing: { get: async () => config },
      deregistrations: { list: async () => records },
      now: () => TODAY,
    });

  it('keeps an open record overdue after the old months are paid, where the derived standing is up to date', async () => {
    expect(await build([]).summary()).toMatchObject({ upToDate: 1, overdue: 0 });
    expect(await build([open('2026-08')]).summary()).toMatchObject({ upToDate: 0, overdue: 1, ids: { overdue: ['gone'] } });
  });

  it('ignores a closed record', async () => {
    expect(await build([closed('2026-08')]).summary()).toMatchObject({ upToDate: 1, overdue: 0 });
  });
});
