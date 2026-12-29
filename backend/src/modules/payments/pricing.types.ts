/** Whole Argentine pesos. Always a safe non-negative integer, never a decimal. */
export type Money = number;

/** A calendar month as `YYYY-MM`. */
export type Period = string;

/** Amounts in force from `effectiveFrom` (inclusive) until a later tariff replaces them. */
export interface Tariff {
  effectiveFrom: Period;
  enrollment: Money;
  socialFee: Money;
  activityFee: Money;
  carnetReplacement: Money;
  /** One class of any discipline, for a member who enrolls by class. Absent: the club set no price and does not offer it. */
  classPrice?: Money;
}

/** Late surcharge per activity that applies from `fromDay` of the month until the next tier starts. */
export interface SurchargeTier {
  fromDay: number;
  amount: Money;
}

/** A new member enrolling after `afterDay` pays `feePercent` of the social fee and of each activity fee. */
export interface ProrationRule {
  afterDay: number;
  feePercent: number;
}

/**
 * Enrolling by class: a new member who joins in the last days of the month pays the enrollment and some classes
 * instead of that month's fees.
 */
export interface ClassPassRule {
  /** How many last days of the month offer it, the last one included: with 5, December offers it from the 27th. */
  lastDays: number;
  /** The share of each class that belongs to the discipline; the rest is the club's. */
  disciplinePercent: number;
}

export interface ProrationContext {
  isNewMember: boolean;
  /** Day of the month the member enrolls on. */
  enrollmentDay: number;
}
