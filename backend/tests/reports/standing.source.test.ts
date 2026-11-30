import { describe, expect, it } from 'vitest';
import type { AccountMember } from '../../src/modules/payments/account.js';
import type { ActivityPause } from '../../src/modules/payments/activity-pause.types.js';
import type { DeregistrationRecord } from '../../src/modules/payments/deregistration.types.js';
import type { ChargeLine } from '../../src/modules/payments/charge.types.js';
import type { Payment } from '../../src/modules/payments/payment.types.js';
import type { PricingConfig } from '../../src/modules/payments/pricing-config.types.js';
import { createPaymentIncomeSource } from '../../src/modules/reports/income.source.js';
import { createReportService } from '../../src/modules/reports/report.service.js';
import { createAccountStandingSource } from '../../src/modules/reports/standing.source.js';
import { membership } from '../payments/payment.helpers.js';

// The earliest tariff month is the first month that can be owed.
const PRICING = { tariffs: [{ effectiveFrom: '2026-09' }] } as unknown as PricingConfig;
const LUCIA: AccountMember = { id: 'm1', status: 'active' };

const social = (period: string): ChargeLine => ({ kind: 'socialFee', period, amount: 1000 });
const fee = (period: string, disciplineId = 'basket'): ChargeLine => ({ kind: 'activityFee', period, disciplineId, amount: 3000 });
const month = (period: string) => [social(period), fee(period)];

function payment(lines: ChargeLine[], overrides: Partial<Payment> = {}): Payment {
  return {
    id: 'p1',
    receiptNumber: 1,
    memberId: 'm1',
    method: 'cash',
    paymentDate: '2026-10-05',
    lines,
    total: lines.reduce((total, line) => total + line.amount, 0),
    createdBy: 'u1',
    createdAt: '2026-10-05T12:00:00.000Z',
    ...overrides,
  };
}

interface Data {
  member?: AccountMember;
  payments?: Payment[];
  disciplineIds?: string[];
  records?: DeregistrationRecord[];
  pauses?: ActivityPause[];
}

function sources({ member = LUCIA, payments = [], disciplineIds = ['basket'], records = [], pauses = [] }: Data) {
  return {
    members: { list: async () => [member] },
    memberships: { list: async () => disciplineIds.map((id) => membership(id, '2026-09-01', undefined, member.id)) },
    payments: { list: async () => payments },
    pricing: { get: async () => PRICING },
    deregistrations: { list: async () => records },
    activityPauses: { list: async () => pauses },
  };
}

const upToDate = async (data: Data, period = '2026-10') => [...(await createAccountStandingSource(sources(data)).upToDate(period))];

const record = (frozenThrough: string, closedOn?: string): DeregistrationRecord => ({
  memberId: 'm1',
  deregisteredOn: `${frozenThrough}-11`,
  frozenThrough,
  recordedAt: '2026-10-11T12:00:00.000Z',
  ...(closedOn ? { closedOn } : {}),
});

describe('account standing source: who is up to date through a month', () => {
  it('includes an active member who owes nothing through the month', async () => {
    expect(await upToDate({ payments: [payment([...month('2026-09'), ...month('2026-10')])] })).toEqual(['m1']);
  });

  it('leaves out a member who still owes an earlier month', async () => {
    expect(await upToDate({ payments: [payment(month('2026-10'))] })).toEqual([]);
  });

  it('leaves out a member who owes the social fee of the month', async () => {
    expect(await upToDate({ payments: [payment([...month('2026-09'), fee('2026-10')])] })).toEqual([]);
  });

  it('leaves out a member who owes another discipline', async () => {
    const payments = [payment([...month('2026-09'), ...month('2026-10')])];

    expect(await upToDate({ payments, disciplineIds: ['basket', 'judo'] })).toEqual([]);
  });

  it('ignores what is owed after the month', async () => {
    expect(await upToDate({ payments: [payment(month('2026-09'))] }, '2026-09')).toEqual(['m1']);
  });

  it('does not count an annulled payment as paid', async () => {
    const annulment = { reason: 'Error', annulledBy: 'u2', annulledAt: '2026-10-06T10:00:00.000Z' };
    const payments = [payment(month('2026-09'), { annulment }), payment(month('2026-10'))];

    expect(await upToDate({ payments })).toEqual([]);
  });

  it('does not count a month without activity as owed', async () => {
    const pause: ActivityPause = { id: 'a1', memberId: 'm1', disciplineId: 'judo', period: '2026-10', markedBy: 'u1', markedAt: '2026-10-05T12:00:00.000Z' };
    const payments = [payment([...month('2026-09'), fee('2026-09', 'judo'), ...month('2026-10')])];

    expect(await upToDate({ payments, disciplineIds: ['basket', 'judo'], pauses: [pause] })).toEqual(['m1']);
  });

  it('leaves out an inactive member', async () => {
    const payments = [payment([...month('2026-09'), ...month('2026-10')])];

    expect(await upToDate({ member: { id: 'm1', status: 'inactive' }, payments })).toEqual([]);
  });

  it('leaves out a member deregistered in or before the month, even with the old debt paid', async () => {
    const payments = [payment([...month('2026-09'), ...month('2026-10')])];

    expect(await upToDate({ payments, records: [record('2026-10')] })).toEqual([]);
  });

  it('keeps a month that precedes the deregistration', async () => {
    expect(await upToDate({ payments: [payment(month('2026-09'))], records: [record('2026-10')] }, '2026-09')).toEqual(['m1']);
  });

  it('does not owe the months before a re-registration', async () => {
    expect(await upToDate({ payments: [payment(month('2026-10'))], records: [record('2026-09', '2026-10-05')] })).toEqual(['m1']);
  });
});

describe('discipline settlement over stored payments', () => {
  it('leaves a member who owes an earlier month off the list and still counts their fee', async () => {
    const stored = sources({ payments: [payment(month('2026-10'))] });
    const report = await createReportService({
      income: createPaymentIncomeSource(stored.payments),
      standing: createAccountStandingSource(stored),
      members: { list: async () => [{ id: 'm1', memberNumber: '0001', firstName: 'Lucía', lastName: 'Pérez' }] },
      disciplines: { findByIds: async () => [{ id: 'basket', name: 'Básquet' }] },
    }).disciplineSettlement({ period: '2026-10', disciplineId: 'basket' });

    expect(report).toMatchObject({ students: [], feeTotal: 3000 });
  });
});
