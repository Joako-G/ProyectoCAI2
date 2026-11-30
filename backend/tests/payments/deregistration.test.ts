import { describe, expect, it } from 'vitest';
import { accountStanding, memberStanding, owedConcepts } from '../../src/modules/payments/account.js';
import { dueDateOf, frozenThroughFor, reconstructDeregistrationDate } from '../../src/modules/payments/deregistration.js';
import type { DeregistrationRecord } from '../../src/modules/payments/deregistration.types.js';
import type { ChargeLine } from '../../src/modules/payments/charge.types.js';
import type { Payment } from '../../src/modules/payments/payment.types.js';
import type { Membership } from '../../src/modules/memberships/membership.types.js';
import { DEFAULT_SURCHARGE_TIERS } from '../../src/modules/payments/pricing.js';

const ACTIVE = { id: 'm1', status: 'active' as const };
const rules = { surchargeTiers: DEFAULT_SURCHARGE_TIERS, deregistrationThreshold: 2 };

function basket(startDate: string): Membership {
  return {
    id: `m1-basket-${startDate}`,
    memberId: 'm1',
    disciplineId: 'basket',
    startDate,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

/** A payment of the social and basket fees of the given months, made on `paymentDate`. */
function paid(paymentDate: string, periods: string[], overrides: Partial<Payment> = {}): Payment {
  const lines: ChargeLine[] = periods.flatMap((period) => [
    { kind: 'socialFee' as const, period, amount: 20000 },
    { kind: 'activityFee' as const, period, disciplineId: 'basket', amount: 20000 },
  ]);
  return {
    id: `pay-${paymentDate}-${periods.join('-')}`,
    receiptNumber: 1,
    memberId: 'm1',
    method: 'cash',
    paymentDate,
    lines,
    total: lines.reduce((sum, line) => sum + line.amount, 0),
    createdBy: 'u1',
    createdAt: `${paymentDate}T12:00:00.000Z`,
    ...overrides,
  };
}

const record = (overrides: Partial<DeregistrationRecord> = {}): DeregistrationRecord => ({
  memberId: 'm1',
  deregisteredOn: '2026-08-11',
  frozenThrough: '2026-08',
  recordedAt: '2026-11-28T10:00:00.000Z',
  ...overrides,
});

describe('dueDateOf', () => {
  it('is the first day after the surcharge-free tier, in the month itself', () => {
    expect(dueDateOf('2026-07', DEFAULT_SURCHARGE_TIERS)).toBe('2026-07-11');
  });

  it('is the first of the next month when the free tier covers the whole month', () => {
    expect(dueDateOf('2026-08', [{ fromDay: 1, amount: 0 }])).toBe('2026-09-01');
    expect(dueDateOf('2026-12', [{ fromDay: 1, amount: 0 }])).toBe('2027-01-01');
  });

  it('is the first of the next month when the day after the free tier does not exist in a short month', () => {
    const tiers = [{ fromDay: 1, amount: 0 }, { fromDay: 31, amount: 3000 }];
    expect(dueDateOf('2026-02', tiers)).toBe('2026-03-01');
    expect(dueDateOf('2026-03', tiers)).toBe('2026-03-31');
  });
});

describe('reconstructDeregistrationDate', () => {
  const base = { member: ACTIVE, memberships: [basket('2026-07-01')], payments: [] as Payment[], firstPeriod: '2026-01', asOf: '2026-11-28', rules };

  it('is the due date on which the threshold-th unpaid month became due, even when evaluated much later', () => {
    // July is due on 07-11 (count 1), August on 08-11 (count 2).
    expect(reconstructDeregistrationDate(base)).toBe('2026-08-11');
  });

  it('counts a payment made before the threshold was reached', () => {
    // July paid on 08-05: August alone is 1 on 08-11, September makes 2 on 09-11.
    expect(reconstructDeregistrationDate({ ...base, payments: [paid('2026-08-05', ['2026-07'])] })).toBe('2026-09-11');
  });

  it('uses the start of the current uninterrupted stretch, not an older one the member climbed out of', () => {
    // Deregistered on 08-11, paid July on 08-20 (back to 1), September falls due on 09-11 (2 again).
    expect(reconstructDeregistrationDate({ ...base, payments: [paid('2026-08-20', ['2026-07'])] })).toBe('2026-09-11');
  });

  it('ignores annulled payments, as the rest of the account does', () => {
    const annulled = paid('2026-08-05', ['2026-07'], { annulment: { reason: 'x', annulledBy: 'u1', annulledAt: '2026-09-01T00:00:00.000Z' } });
    expect(reconstructDeregistrationDate({ ...base, payments: [annulled] })).toBe('2026-08-11');
  });

  it('ignores payments of other members and payments after the evaluation date', () => {
    const other = paid('2026-08-05', ['2026-07'], { memberId: 'm2' });
    const future = paid('2026-12-05', ['2026-07']);
    expect(reconstructDeregistrationDate({ ...base, payments: [other, future] })).toBe('2026-08-11');
  });

  it('counts the current month only from the day it is due', () => {
    const october = { ...base, memberships: [basket('2026-10-01')] };
    expect(reconstructDeregistrationDate({ ...october, asOf: '2026-11-11' })).toBe('2026-11-11');
    // On 11-10 November is not due, so only October counts: not deregistered, fallback to the evaluation date.
    expect(reconstructDeregistrationDate({ ...october, asOf: '2026-11-10' })).toBe('2026-11-10');
  });

  it('honours the threshold it is given', () => {
    expect(reconstructDeregistrationDate({ ...base, rules: { ...rules, deregistrationThreshold: 3 } })).toBe('2026-09-11');
  });

  it('falls back to the evaluation date when the member is not deregistered on it', () => {
    // Exact reconstruction is impossible: nothing ever reached the threshold, so the evaluation date is the best answer.
    expect(reconstructDeregistrationDate({ ...base, payments: [paid('2026-11-02', ['2026-07', '2026-08', '2026-09', '2026-10'])] })).toBe('2026-11-28');
  });
});

describe('frozenThroughFor', () => {
  it('reads only the open record of the member', () => {
    const records = [
      record({ memberId: 'm2', frozenThrough: '2026-05' }),
      record({ frozenThrough: '2026-03', closedOn: '2026-04-02' }),
      record({ frozenThrough: '2026-08', closedOn: null }),
    ];
    expect(frozenThroughFor(records, 'm1')).toBe('2026-08');
    expect(frozenThroughFor(records, 'm3')).toBeUndefined();
    expect(frozenThroughFor([record({ closedOn: '2026-09-01' })], 'm1')).toBeUndefined();
  });
});

describe('a frozen account', () => {
  const base = { member: ACTIVE, memberships: [basket('2026-07-01')], payments: [] as Payment[], firstPeriod: '2026-01', asOf: '2026-11-28' };

  it('owes the months up to frozenThrough and none after it', () => {
    const owed = owedConcepts({ ...base, frozenThrough: '2026-08' });
    expect(owed.map((entry) => entry.period)).toEqual(['2026-07', '2026-08']);
  });

  it('is unchanged without a frozen month, and a frozen month after the as-of month does not extend the debt', () => {
    expect(owedConcepts({ ...base }).map((entry) => entry.period)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    expect(owedConcepts({ ...base, frozenThrough: '2027-03' }).map((entry) => entry.period)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
  });

  it('stops at the deactivation month when that comes first, and at frozenThrough when that does', () => {
    const early = { id: 'm1', status: 'inactive' as const, deactivation: { date: '2026-07-20' } };
    const late = { id: 'm1', status: 'inactive' as const, deactivation: { date: '2026-10-20' } };
    expect(owedConcepts({ ...base, member: early, frozenThrough: '2026-08' }).map((entry) => entry.period)).toEqual(['2026-07']);
    expect(owedConcepts({ ...base, member: late, frozenThrough: '2026-08' }).map((entry) => entry.period)).toEqual(['2026-07', '2026-08']);
  });

  it('stays owed and deregistered after paying one old month, and still after paying all of them', () => {
    const frozen = { ...base, frozenThrough: '2026-08' };
    const oneMonth = owedConcepts({ ...frozen, payments: [paid('2026-11-28', ['2026-07'])] });
    expect(oneMonth.map((entry) => entry.period)).toEqual(['2026-08']);
    expect(accountStanding(oneMonth, '2026-11-28', rules, true)).toBe('deregistered');
    const allMonths = owedConcepts({ ...frozen, payments: [paid('2026-11-28', ['2026-07', '2026-08'])] });
    expect(allMonths).toEqual([]);
    expect(accountStanding(allMonths, '2026-11-28', rules, true)).toBe('deregistered');
  });

  it('keeps the derived standing when nothing is frozen', () => {
    expect(accountStanding([], '2026-11-28', rules)).toBe('up_to_date');
    expect(accountStanding([], '2026-11-28', rules, false)).toBe('up_to_date');
  });

  it('memberStanding reads the frozen month', () => {
    const input = { ...base, payments: [paid('2026-11-28', ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'])] };
    expect(memberStanding(input, rules)).toBe('up_to_date');
    expect(memberStanding({ ...input, frozenThrough: '2026-08' }, rules)).toBe('deregistered');
  });
});
