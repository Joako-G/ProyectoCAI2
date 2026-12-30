import type { Money, Period } from './pricing.types.js';

/** The concepts a scholarship may cover. */
export const BENEFIT_CONCEPTS = ['enrollment', 'socialFee', 'activityFee', 'carnetReplacement'] as const;
export type BenefitConcept = (typeof BENEFIT_CONCEPTS)[number];

/** How much of a concept is covered: a percentage of its price, or a fixed amount never above it. */
export interface Coverage {
  kind: 'percent' | 'amount';
  value: number;
}

export type FeeCoverage = Record<BenefitConcept, Coverage>;

/** What a member does not pay, and in which months (both inclusive; `through` null has no end). */
export interface FeeBenefit {
  memberId: string;
  /** The scholarship's name, copied to the receipt lines it reduces. */
  name: string;
  from: Period;
  through: Period | null;
  coverage: FeeCoverage;
  /** Whether what is left to pay of an activity fee takes the late surcharge. */
  surcharge: boolean;
  /**
   * The monthly fees covered in full at today's prices, which are therefore not owed. Resolved by the source because a
   * fixed amount covers a fee in full or not depending on the tariff, and an owed month is charged at today's tariff.
   */
  waives: { socialFee: boolean; activityFee: boolean };
}

/** Where the scholarships in force come from, already resolved against today's prices. */
export interface FeeBenefitSource {
  list(): Promise<FeeBenefit[]>;
}

/** The part of `price` that is covered, in whole pesos and never above the price. */
export function coveredAmount(coverage: Coverage, price: Money): Money {
  return coverage.kind === 'percent' ? Math.floor((price * coverage.value) / 100) : Math.min(coverage.value, price);
}

/** Whether nothing is left to pay of `price`. A free concept with no coverage is not a benefit. */
export function coversFully(coverage: Coverage, price: Money): boolean {
  return coverage.value > 0 && coveredAmount(coverage, price) >= price;
}

/** The member's benefits among everyone's. */
export function benefitsOf(benefits: readonly FeeBenefit[], memberId: string): FeeBenefit[] {
  return benefits.filter((benefit) => benefit.memberId === memberId);
}

/** The benefit in force that month, among one member's. A member never holds two in the same month. */
export function benefitIn(benefits: readonly FeeBenefit[] | undefined, period: Period): FeeBenefit | undefined {
  return benefits?.find((benefit) => benefit.from <= period && (benefit.through === null || period <= benefit.through));
}
