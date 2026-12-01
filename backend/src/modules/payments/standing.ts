import { ValidationError } from '../../shared/errors.js';
import type { SurchargeTier } from './pricing.types.js';

/**
 * Unpaid months at or above which the member is deregistered, until the head secretary sets another value
 * in the pricing configuration (docs/team-handoff.md, "Deregistration").
 */
export const DEFAULT_DEREGISTRATION_THRESHOLD = 2;

/** Last day of the month the fees are due when no tier is free of surcharge to derive it from. */
const FALLBACK_LAST_FREE_DAY = 10;

function assertCount(value: number, field: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new ValidationError({ [field]: 'Must be a non-negative whole number' });
  }
}

/** Deregistered from `threshold` unpaid months onward. */
export function isDeregistered(
  unpaidPeriodCount: number,
  threshold: number = DEFAULT_DEREGISTRATION_THRESHOLD,
): boolean {
  assertCount(unpaidPeriodCount, 'unpaidPeriodCount');
  assertCount(threshold, 'threshold');
  return unpaidPeriodCount >= threshold;
}

/**
 * The last day of a month that can be paid with no surcharge: the day before the tier after the free one
 * starts. A free tier with no tier after it covers the whole month, so no day follows it (`Infinity`).
 * With no free tier configured the day is not derivable and 10 is used, the club's usual free tier.
 */
export function lastSurchargeFreeDay(tiers: readonly SurchargeTier[]): number {
  const freeIndex = tiers.findIndex((tier) => tier.amount === 0);
  if (freeIndex === -1) return FALLBACK_LAST_FREE_DAY;
  const next = tiers[freeIndex + 1];
  return next ? next.fromDay - 1 : Infinity;
}

/**
 * The first day the fees of `period` count toward the standing: the day after the surcharge-free tier ends.
 * A free tier that covers the whole month never ends inside it, so the month falls due on the 1st of the next one.
 */
export function dueDateOf(period: string, tiers: readonly SurchargeTier[]): string {
  const lastFree = lastSurchargeFreeDay(tiers);
  if (Number.isFinite(lastFree)) return `${period}-${String(lastFree + 1).padStart(2, '0')}`;
  const [year, month] = period.split('-').map(Number) as [number, number];
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
}

/**
 * Whether the fees of `period` count toward the standing on `asOf`: any past month, and the current one only
 * from the day after the surcharge-free tier ends. A future month never counts.
 */
export function isDue(period: string, asOf: string, tiers: readonly SurchargeTier[]): boolean {
  const currentMonth = asOf.slice(0, 7);
  if (period < currentMonth) return true;
  if (period > currentMonth) return false;
  return Number(asOf.slice(8, 10)) > lastSurchargeFreeDay(tiers);
}
