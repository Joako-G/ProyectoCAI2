/** Amounts in whole pesos, in force from `effectiveFrom` (`YYYY-MM`) until a later tariff replaces them. */
export interface Tariff {
  effectiveFrom: string;
  enrollment: number;
  socialFee: number;
  activityFee: number;
  carnetReplacement: number;
  /** One class of any discipline, for a new member enrolling by class. Absent: the club does not offer it. */
  classPrice?: number;
}

/** Late surcharge per activity from `fromDay` of the month until the next tier starts. */
export interface SurchargeTier {
  fromDay: number;
  amount: number;
}

/** A new member enrolling after `afterDay` pays `feePercent` of each activity fee. */
export interface ProrationRule {
  afterDay: number;
  feePercent: number;
}

/**
 * A new member who joins in the `lastDays` last days of a month may pay some classes instead of that month's fees;
 * `disciplinePercent` of each class belongs to the discipline and the rest to the club.
 */
export interface ClassPassRule {
  lastDays: number;
  disciplinePercent: number;
}

/** Mirrors `GET /api/pricing`; tariffs arrive ordered by `effectiveFrom`. */
export interface PricingConfig {
  tariffs: Tariff[];
  surchargeTiers: SurchargeTier[];
  prorationRule: ProrationRule;
  classPassRule: ClassPassRule;
  /** Due, unpaid months from which a member is deregistered. */
  deregistrationThreshold: number;
}
