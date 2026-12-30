import type { FeeBenefit } from './fee-benefit.js';
import type { ClassPassRule, Money, Period, ProrationRule, SurchargeTier, Tariff } from './pricing.types.js';

/** Club-local calendar date as `YYYY-MM-DD`. The caller converts instants using CLUB_TIME_ZONE. */
export type ClubDate = string;

/** One payable concept the caller decided is owed and is being collected now. */
export type ChargeConcept =
  | { kind: 'enrollment' }
  | { kind: 'socialFee'; period: Period }
  | { kind: 'activityFee'; period: Period; disciplineId: string }
  /** Some classes of one discipline, sold instead of the month's fees to a member who enrolls at the end of it. */
  | { kind: 'classPass'; period: Period; disciplineId: string; quantity: number }
  | { kind: 'carnetReplacement' };

/** Present only when this charge is a first-time registration (new member or re-registration). */
export interface FirstTimeRegistration {
  enrollmentDate: ClubDate;
  /**
   * Set when the member enrolled by class: that month's social fee was not charged and is not owed. It is kept on the
   * registration because the social fee belongs to the month, not to any one discipline's classes.
   */
  byClass?: true;
}

export interface ChargeInput {
  tariffs: readonly Tariff[];
  surchargeTiers: readonly SurchargeTier[];
  prorationRule: ProrationRule;
  classPassRule: ClassPassRule;
  paymentDate: ClubDate;
  registration?: FirstTimeRegistration;
  concepts: readonly ChargeConcept[];
  /**
   * The caller states the member is up to date, so the month after the payment month may be paid in
   * advance, only while its social and activity fees equal the current month's. Off by default.
   */
  allowAdvance?: boolean;
  /** The member's own scholarships. Each concept is reduced by the one in force in its month. */
  benefits?: readonly FeeBenefit[];
}

export const CHARGE_LINE_KINDS = ['enrollment', 'socialFee', 'activityFee', 'activitySurcharge', 'classPass', 'carnetReplacement'] as const;
export type ChargeLineKind = (typeof CHARGE_LINE_KINDS)[number];

export interface ChargeLine {
  kind: ChargeLineKind;
  /** The period paid for; for enrollment and carnet replacement, the payment month. */
  period: Period;
  /** Set on activity fee and class lines, and on the surcharge line linked to an activity. */
  disciplineId?: string;
  /** What is collected, already without the part a scholarship covers. */
  amount: Money;
  /** Set when a scholarship reduced the line: the part it covered, and its name as it was that day. */
  covered?: Money;
  scholarship?: string;
  /** Set on the monthly fee lines (social and activity): true when the first-registration proration reduced it. */
  prorated?: boolean;
  /** Set on class lines: how many classes `amount` pays for. */
  quantity?: number;
  /** Set on class lines: the part of `amount` that belongs to the discipline when it was charged. The rest is the club's. */
  disciplineAmount?: Money;
}

export interface Charge {
  lines: ChargeLine[];
  total: Money;
}
