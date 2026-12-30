import type { FeeCoverage } from '../../src/modules/payments/fee-benefit.js';

const NOTHING = { kind: 'percent', value: 0 } as const;
const ALL = { kind: 'percent', value: 100 } as const;

/** A coverage with only the given concepts covered. */
export function coverage(covered: Partial<FeeCoverage>): FeeCoverage {
  return { enrollment: NOTHING, socialFee: NOTHING, activityFee: NOTHING, carnetReplacement: NOTHING, ...covered };
}

/** `Beca total`: the scholar pays nothing. */
export const TOTAL = coverage({ enrollment: ALL, socialFee: ALL, activityFee: ALL, carnetReplacement: ALL });
/** `Media beca`: the activity fee only. */
export const HALF = coverage({ activityFee: ALL });
