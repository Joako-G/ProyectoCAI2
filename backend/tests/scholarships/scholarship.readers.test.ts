import { describe, expect, it, vi } from 'vitest';
import { createAccessService } from '../../src/modules/access/access.service.js';
import { createEnrollmentService } from '../../src/modules/enrollment/enrollment.service.js';
import type { Member, MemberCreateInput } from '../../src/modules/members/member.types.js';
import { createMemberSummaryService } from '../../src/modules/members/member-summary.service.js';
import { describeReceiptLine } from '../../src/modules/notices/notice.message.js';
import { createNoticeService } from '../../src/modules/notices/notice.service.js';
import type { FeeBenefit } from '../../src/modules/payments/fee-benefit.js';
import type { Payment, RegisterPaymentInput } from '../../src/modules/payments/payment.types.js';
import { DEFAULT_CLASS_PASS_RULE, DEFAULT_PRORATION_RULE } from '../../src/modules/payments/pricing.js';
import { createReportService } from '../../src/modules/reports/report.service.js';
import { createAccountStandingSource } from '../../src/modules/reports/standing.source.js';
import { toBenefit } from '../../src/modules/scholarships/scholarship.source.js';
import { EnrollmentCollectionError } from '../../src/shared/errors.js';
import { MEMBER_ID, membership } from '../payments/payment.helpers.js';
import { HALF, TOTAL } from './scholarship.helpers.js';

const TARIFF = { effectiveFrom: '2026-08', enrollment: 30_000, socialFee: 20_000, activityFee: 25_000, carnetReplacement: 5_000 };
const lucia = { id: MEMBER_ID, memberNumber: '0007', firstName: 'Lucía', lastName: 'Ríos', dni: '30111222', birthDate: '1990-03-15', whatsapp: '1155551234', status: 'active' } as unknown as Member;
const now = () => new Date('2026-10-20T15:00:00Z');

/** Everything a reader of the accounts takes; Lucía has unpaid months since August unless a scholarship covers them. */
const sources = (granted: FeeBenefit[]) => ({
  members: { list: async () => [lucia] },
  memberships: { list: async () => [membership('basket', '2026-08-01')] },
  payments: { list: async () => [] as Payment[] },
  pricing: {
    get: async () => ({ tariffs: [TARIFF], surchargeTiers: [{ fromDay: 1, amount: 0 }, { fromDay: 11, amount: 2_000 }], prorationRule: DEFAULT_PRORATION_RULE, classPassRule: DEFAULT_CLASS_PASS_RULE, deregistrationThreshold: 6 }),
  },
  benefits: { list: async () => granted },
  now,
});
const holding = (coverage = TOTAL, through: string | null = null) => [toBenefit({ memberId: MEMBER_ID, name: 'Beca', from: '2026-01', through, coverage, surcharge: true }, TARIFF)];

describe('a scholar at the entrance', () => {
  it('enters as up to date, and a member without a scholarship as a debtor', async () => {
    expect(await createAccessService(sources(holding())).check(lucia.dni)).toMatchObject({ result: 'green', reason: 'up_to_date' });
    expect(await createAccessService(sources([])).check(lucia.dni)).toMatchObject({ result: 'yellow', reason: 'debtor' });
  });

  it('is told through which month it is covered when the scholarship ends', async () => {
    expect(await createAccessService(sources(holding(TOTAL, '2026-12'))).check(lucia.dni)).toMatchObject({ result: 'green', member: { paidThrough: '2026-12' } });
  });
});

describe('a scholar in the notices, the counts and the register', () => {
  const notices = (granted: FeeBenefit[]) =>
    createNoticeService({
      ...sources(granted),
      disciplines: { findByIds: async () => [] },
      sender: { prepare: ({ message }: { message: string }) => ({ link: message }) },
      receipts: { render: async () => { throw new Error('unused'); } },
    } as unknown as Parameters<typeof createNoticeService>[0]);

  it('is not asked for money when everything is covered, and only for its part when it is not', async () => {
    expect((await notices(holding()).debtNotices()).rows).toEqual([]);
    expect((await notices(holding(HALF)).debtNotices()).rows).toMatchObject([{ total: 60_000, unpaidPeriodCount: 3 }]);
  });

  it('counts as up to date', async () => {
    expect(await createMemberSummaryService(sources(holding()) as unknown as Parameters<typeof createMemberSummaryService>[0]).summary()).toMatchObject({ upToDate: 1 });
    expect(await createAccountStandingSource(sources(holding())).upToDate('2026-10')).toEqual(new Set([MEMBER_ID]));
    expect(await createAccountStandingSource(sources([])).upToDate('2026-10')).toEqual(new Set());
  });
});

describe('the receipt and the settlement', () => {
  it('names the scholarship on the line it reduced', () => {
    expect(describeReceiptLine({ kind: 'socialFee', period: '2026-10', amount: 0, covered: 20_000, scholarship: 'Beca total' }, () => '')).toBe('Cuota social octubre de 2026 (Beca total)');
  });

  it('does not list a student who paid nothing', async () => {
    const entry = { receiptNumber: 1, date: '2026-10-20', method: 'cash' as const, memberId: MEMBER_ID, concept: 'activityFee' as const, period: '2026-10', disciplineId: 'basket', annulled: false };
    const report = (amount: number) =>
      createReportService({
        income: { list: async () => [{ ...entry, amount }] },
        standing: { upToDate: async () => new Set([MEMBER_ID]) },
        members: { list: async () => [lucia] },
        disciplines: { findByIds: async () => [{ id: 'basket', name: 'Básquet' }] },
      } as unknown as Parameters<typeof createReportService>[0]).disciplineSettlement({ period: '2026-10', disciplineId: 'basket' });
    expect((await report(0)).students).toEqual([]);
    expect((await report(12_500)).students).toHaveLength(1);
  });
});

describe('taking on a new member with a scholarship', () => {
  const PAYMENT = { concepts: [{ kind: 'enrollment' }], method: 'cash' } as RegisterPaymentInput;
  function setup(register: () => Promise<Payment>) {
    const order: string[] = [];
    const grant = vi.fn(async () => void order.push('grant'));
    const removeForMember = vi.fn(async () => undefined);
    const service = createEnrollmentService({
      members: { list: async () => [], create: async () => lucia, removeNewlyCreated: async () => true },
      memberships: { removeForMember: async () => undefined },
      payments: { list: async () => [], listForMember: async () => [], register: async () => { order.push('collect'); return register(); } },
      scholarships: { grant, removeForMember },
      now,
    });
    return { service, grant, removeForMember, order };
  }

  it('grants it from this month, before collecting', async () => {
    const { service, grant, order } = setup(async () => ({}) as Payment);
    await service.registerNewMember({} as MemberCreateInput, PAYMENT, 'actor', { typeId: 'total', through: null });
    expect(grant).toHaveBeenCalledWith(MEMBER_ID, { typeId: 'total', through: null, from: '2026-10' }, 'actor');
    expect(order).toEqual(['grant', 'collect']);
  });

  it('undoes it with the member when the collection fails', async () => {
    const { service, removeForMember } = setup(async () => { throw new Error('refused'); });
    await expect(service.registerNewMember({} as MemberCreateInput, PAYMENT, 'actor', { typeId: 'total' })).rejects.toBeInstanceOf(EnrollmentCollectionError);
    expect(removeForMember).toHaveBeenCalledWith(MEMBER_ID, 'actor');
  });

  it('grants nothing when none was asked for', async () => {
    const { service, grant } = setup(async () => ({}) as Payment);
    await service.registerNewMember({} as MemberCreateInput, PAYMENT, 'actor');
    expect(grant).not.toHaveBeenCalled();
  });
});
