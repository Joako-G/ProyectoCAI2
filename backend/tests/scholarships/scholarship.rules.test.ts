import { describe, expect, it } from 'vitest';
import { owedConcepts } from '../../src/modules/payments/account.js';
import { calculateCharge } from '../../src/modules/payments/charge.js';
import type { ChargeInput } from '../../src/modules/payments/charge.types.js';
import { benefitIn, coversFully, coveredAmount } from '../../src/modules/payments/fee-benefit.js';
import { DEFAULT_CLASS_PASS_RULE, DEFAULT_PRORATION_RULE } from '../../src/modules/payments/pricing.js';
import { toBenefit } from '../../src/modules/scholarships/scholarship.source.js';
import { validateScholarshipGrant, validateScholarshipType } from '../../src/modules/scholarships/scholarship.validation.js';
import { ConflictError, ValidationError } from '../../src/shared/errors.js';
import { MEMBER_ID, membership } from '../payments/payment.helpers.js';
import { HALF, TOTAL, coverage } from './scholarship.helpers.js';

const TARIFF = { effectiveFrom: '2026-08', enrollment: 30_000, socialFee: 20_000, activityFee: 25_000, carnetReplacement: 5_000, classPrice: 10_000 };
const benefit = (terms = TOTAL, span: { from?: string; through?: string | null; surcharge?: boolean } = {}) =>
  toBenefit({ memberId: MEMBER_ID, name: 'Beca', from: '2026-01', through: null, surcharge: true, ...span, coverage: terms }, TARIFF);

const input = (overrides: Partial<ChargeInput>): ChargeInput => ({
  tariffs: [TARIFF],
  surchargeTiers: [{ fromDay: 1, amount: 0 }, { fromDay: 11, amount: 2_000 }],
  prorationRule: DEFAULT_PRORATION_RULE,
  classPassRule: DEFAULT_CLASS_PASS_RULE,
  paymentDate: '2026-10-20',
  concepts: [{ kind: 'socialFee', period: '2026-10' }, { kind: 'activityFee', period: '2026-10', disciplineId: 'basket' }],
  ...overrides,
});

describe('how much a scholarship covers', () => {
  it('covers a percentage in whole pesos, or a fixed amount never above the price', () => {
    expect(coveredAmount({ kind: 'percent', value: 50 }, 25_001)).toBe(12_500);
    expect(coveredAmount({ kind: 'amount', value: 8_000 }, 25_000)).toBe(8_000);
    expect(coveredAmount({ kind: 'amount', value: 90_000 }, 25_000)).toBe(25_000);
  });

  it('covers in full only when nothing is left to pay', () => {
    expect(coversFully({ kind: 'percent', value: 100 }, 25_000)).toBe(true);
    expect(coversFully({ kind: 'percent', value: 99 }, 25_000)).toBe(false);
    expect(coversFully({ kind: 'amount', value: 25_000 }, 25_000)).toBe(true);
    expect(coversFully({ kind: 'percent', value: 0 }, 0)).toBe(false);
  });

  it('is in force from its first month through its last, both included', () => {
    const benefits = [benefit(TOTAL, { from: '2026-03', through: '2026-12' })];
    expect(['2026-02', '2026-03', '2026-12', '2027-01'].map((period) => benefitIn(benefits, period) !== undefined)).toEqual([false, true, true, false]);
    expect(benefitIn([benefit()], '2040-01')).toBeDefined();
  });
});

describe('what a scholar owes', () => {
  const owed = (benefits: ReturnType<typeof benefit>[]) =>
    owedConcepts({
      member: { id: MEMBER_ID, status: 'active' },
      memberships: [membership('basket', '2026-01-01')],
      payments: [],
      firstPeriod: '2026-08',
      asOf: '2026-10-20',
      benefits,
    }).map(({ period, concepts }) => [period, concepts.map(({ kind }) => kind)]);

  it('owes nothing while everything is covered', () => {
    expect(owed([benefit()])).toEqual([]);
  });

  it('owes only the social fee when the activity is covered', () => {
    expect(owed([benefit(HALF)])).toEqual([['2026-08', ['socialFee']], ['2026-09', ['socialFee']], ['2026-10', ['socialFee']]]);
  });

  it('owes both fees in the months the scholarship does not reach', () => {
    expect(owed([benefit(TOTAL, { from: '2026-09', through: '2026-09' })])).toEqual([['2026-08', ['socialFee', 'activityFee']], ['2026-10', ['socialFee', 'activityFee']]]);
  });

  it('still owes a fee that is covered in part', () => {
    expect(owed([benefit(coverage({ activityFee: { kind: 'percent', value: 50 } }), { from: '2026-10' })]).at(-1)).toEqual(['2026-10', ['socialFee', 'activityFee']]);
  });

  it('ignores the scholarship of another member', () => {
    expect(owed([{ ...benefit(), memberId: 'someone-else' }])).toHaveLength(3);
  });
});

describe('what a scholar is charged', () => {
  const lines = (overrides: Partial<ChargeInput>) => calculateCharge(input(overrides)).lines.map(({ kind, amount }) => [kind, amount]);

  it('charges the part that is not covered and names the scholarship on the line', () => {
    const charge = calculateCharge(input({ benefits: [benefit(coverage({ activityFee: { kind: 'percent', value: 50 } }))] }));
    expect(charge.lines).toEqual([
      { kind: 'socialFee', period: '2026-10', amount: 20_000, prorated: false },
      { kind: 'activityFee', period: '2026-10', disciplineId: 'basket', amount: 12_500, prorated: false, covered: 12_500, scholarship: 'Beca' },
      { kind: 'activitySurcharge', period: '2026-10', disciplineId: 'basket', amount: 2_000 },
    ]);
    expect(charge.total).toBe(34_500);
  });

  it('adds no surcharge when the scholarship says so', () => {
    const terms = coverage({ activityFee: { kind: 'amount', value: 5_000 } });
    expect(lines({ benefits: [benefit(terms, { surcharge: false })] })).toEqual([['socialFee', 20_000], ['activityFee', 20_000]]);
  });

  it('adds no surcharge to a fee covered in full', () => {
    expect(lines({ benefits: [benefit(HALF)] })).toEqual([['socialFee', 20_000], ['activityFee', 0]]);
  });

  it('charges in full a month the scholarship does not reach', () => {
    const concepts = [{ kind: 'socialFee', period: '2026-09' }, { kind: 'socialFee', period: '2026-10' }] as const;
    expect(lines({ concepts, benefits: [benefit(TOTAL, { from: '2026-10' })] })).toEqual([['socialFee', 20_000], ['socialFee', 0]]);
  });

  it('charges nothing to a new member with everything covered', () => {
    const charge = calculateCharge(input({
      registration: { enrollmentDate: '2026-10-20' },
      concepts: [{ kind: 'enrollment' }, ...input({}).concepts, { kind: 'carnetReplacement' }],
      benefits: [benefit()],
    }));
    expect(charge.total).toBe(0);
    expect(charge.lines).toHaveLength(4);
  });

  it('covers a percentage of the media cuota, not of the whole fee', () => {
    const terms = coverage({ activityFee: { kind: 'percent', value: 50 } });
    expect(lines({ registration: { enrollmentDate: '2026-10-20' }, concepts: [{ kind: 'enrollment' }, ...input({}).concepts], benefits: [benefit(terms)] }))
      .toEqual([['enrollment', 30_000], ['socialFee', 10_000], ['activityFee', 6_250]]);
  });

  it('does not sell classes to a scholar', () => {
    expect(() => calculateCharge(input({
      paymentDate: '2026-10-30',
      registration: { enrollmentDate: '2026-10-30' },
      concepts: [{ kind: 'enrollment' }, { kind: 'classPass', period: '2026-10', disciplineId: 'basket', quantity: 2 }],
      benefits: [benefit(HALF)],
    }))).toThrow(ConflictError);
  });
});

describe('validating a kind of scholarship', () => {
  const type = { name: ' Beca total ', coverage: TOTAL, durationMonths: 12, surcharge: false };
  const errorsOf = (raw: unknown) => {
    try {
      validateScholarshipType(raw);
    } catch (error) {
      return Object.keys((error as ValidationError).fieldErrors);
    }
    return [];
  };

  it('accepts a duration in months or no expiry', () => {
    expect(validateScholarshipType(type)).toEqual({ ...type, name: 'Beca total' });
    expect(validateScholarshipType({ ...type, durationMonths: null }).durationMonths).toBeNull();
  });

  it('refuses a missing name, duration or surcharge, and a percentage above 100', () => {
    expect(errorsOf({ coverage: { ...TOTAL, socialFee: { kind: 'percent', value: 101 } } })).toEqual(['name', 'socialFee', 'durationMonths', 'surcharge']);
    expect(errorsOf({ ...type, durationMonths: 0 })).toEqual(['durationMonths']);
  });

  it('refuses a scholarship that covers nothing', () => {
    expect(errorsOf({ ...type, coverage: coverage({}) })).toEqual(['coverage']);
  });
});

describe('validating a grant', () => {
  it('tells an absent last month from no expiry', () => {
    expect(validateScholarshipGrant({ typeId: 't', from: '2026-10' })).toEqual({ typeId: 't', from: '2026-10' });
    expect(validateScholarshipGrant({ typeId: 't', from: '2026-10', through: null })).toEqual({ typeId: 't', from: '2026-10', through: null });
  });

  it('refuses an impossible month and a last month before the first', () => {
    expect(() => validateScholarshipGrant({ typeId: 't', from: '2026-13' })).toThrow(ValidationError);
    expect(() => validateScholarshipGrant({ typeId: 't', from: '2026-10', through: '2026-09' })).toThrow(ValidationError);
  });
});
