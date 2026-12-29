import type { ClassPassRule, ProrationRule, SurchargeTier, Tariff } from './pricing.types.js';

/**
 * Prices the club can change without a deploy (RF-23, RNF-13). Tariffs are dated and past ones are
 * immutable; the tiers, the proration and class rules and the deregistration threshold are current configuration with no
 * effective date.
 */
export interface PricingConfig {
  tariffs: Tariff[];
  surchargeTiers: SurchargeTier[];
  prorationRule: ProrationRule;
  classPassRule: ClassPassRule;
  /** Due, unpaid months from which a member is deregistered (RNF-13: a parameter, not code). Whole months, at least 1. */
  deregistrationThreshold: number;
}

/** Everything the charge calculation needs for one billing period. */
export interface PricingForPeriod {
  tariff: Tariff;
  surchargeTiers: SurchargeTier[];
  prorationRule: ProrationRule;
}
