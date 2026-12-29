import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import type { PricingConfig } from './pricing-config.types.js';
import type { ClassPassRule, Money, Period, ProrationContext, ProrationRule, SurchargeTier, Tariff } from './pricing.types.js';

// Defaults mirror the owner-confirmed rules in docs/team-handoff.md. They are what the pricing
// configuration returns until an administrator saves a change.
export const DEFAULT_TARIFF: Tariff = {
  effectiveFrom: '2026-01',
  enrollment: 20_000,
  socialFee: 20_000,
  activityFee: 20_000,
  carnetReplacement: 3_000,
};

export const DEFAULT_SURCHARGE_TIERS: readonly SurchargeTier[] = [
  { fromDay: 1, amount: 0 },
  { fromDay: 11, amount: 3_000 },
  { fromDay: 16, amount: 5_000 },
  { fromDay: 21, amount: 7_000 },
];

export const DEFAULT_PRORATION_RULE: ProrationRule = { afterDay: 15, feePercent: 50 };

export const DEFAULT_CLASS_PASS_RULE: ClassPassRule = { lastDays: 5, disciplinePercent: 50 };

export const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_DAY_OF_MONTH = 31;

function fail(field: string, message: string): never {
  throw new ValidationError({ [field]: message });
}

function assertDay(value: number, field: string): void {
  if (!Number.isInteger(value) || value < 1 || value > MAX_DAY_OF_MONTH) {
    fail(field, `Must be a whole day between 1 and ${MAX_DAY_OF_MONTH}`);
  }
}

export function assertPeriod(value: string, field: string): void {
  if (!PERIOD_PATTERN.test(value)) fail(field, 'Must be a period formatted as YYYY-MM');
}

export function assertMoney(value: number, field: string): asserts value is Money {
  if (!Number.isSafeInteger(value) || value < 0) fail(field, 'Must be a non-negative whole number of pesos');
}

export function assertTariff(tariff: Tariff): void {
  assertPeriod(tariff.effectiveFrom, 'effectiveFrom');
  assertMoney(tariff.enrollment, 'enrollment');
  assertMoney(tariff.socialFee, 'socialFee');
  assertMoney(tariff.activityFee, 'activityFee');
  assertMoney(tariff.carnetReplacement, 'carnetReplacement');
  if (tariff.classPrice !== undefined) {
    assertMoney(tariff.classPrice, 'classPrice');
    // A free class is not a price: leaving it out is how the club says it does not offer them.
    if (tariff.classPrice === 0) fail('classPrice', 'Must be at least 1 peso, or absent');
  }
}

/** Every tariff must be valid, and no two may start the same month (the price would depend on input order). */
export function assertTariffs(tariffs: readonly Tariff[]): void {
  const seenEffectiveFrom = new Set<Period>();
  for (const tariff of tariffs) {
    assertTariff(tariff);
    if (seenEffectiveFrom.has(tariff.effectiveFrom)) {
      fail('effectiveFrom', `More than one tariff starts on ${tariff.effectiveFrom}`);
    }
    seenEffectiveFrom.add(tariff.effectiveFrom);
  }
}

/** Returns the tariff whose `effectiveFrom` is the latest one not after `period`. */
export function resolveTariff(tariffs: readonly Tariff[], period: Period): Tariff {
  assertPeriod(period, 'period');
  assertTariffs(tariffs);
  let inForce: Tariff | undefined;
  for (const tariff of tariffs) {
    // YYYY-MM strings compare chronologically.
    if (tariff.effectiveFrom <= period && (!inForce || tariff.effectiveFrom > inForce.effectiveFrom)) {
      inForce = tariff;
    }
  }
  if (!inForce) throw new NotFoundError(`No tariff in force for ${period}`);
  return inForce;
}

/**
 * The first month that can be owed: the earliest tariff `effectiveFrom`. A technical floor, because a month
 * without a tariff cannot be priced; it is not a business rule.
 */
export function earliestTariffPeriod(config: PricingConfig): Period {
  if (config.tariffs.length === 0) throw new ConflictError('No tariffs are configured');
  return config.tariffs.reduce((earliest, tariff) => (tariff.effectiveFrom < earliest ? tariff.effectiveFrom : earliest), config.tariffs[0]!.effectiveFrom);
}

/** Tiers must start at day 1, ascend strictly, stay within the month and carry valid amounts. */
/** The month after a `YYYY-MM` period. */
export function nextPeriod(period: Period): Period {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
}

/** Advance payment is allowed only while the fees do not rise: same social and activity fee as the current month. */
export function sameMonthlyFees(tariffs: readonly Tariff[], a: Period, b: Period): boolean {
  const first = resolveTariff(tariffs, a);
  const second = resolveTariff(tariffs, b);
  return first.socialFee === second.socialFee && first.activityFee === second.activityFee;
}

export function assertSurchargeTiers(tiers: readonly SurchargeTier[]): void {
  if (tiers.length === 0) fail('surchargeTiers', 'At least one tier is required');
  if (tiers[0].fromDay !== 1) fail('surchargeTiers', 'The first tier must start on day 1');
  let previousDay = 0;
  for (const tier of tiers) {
    assertDay(tier.fromDay, 'surchargeTiers');
    assertMoney(tier.amount, 'surchargeTiers');
    if (tier.fromDay <= previousDay) fail('surchargeTiers', 'Tiers must be in strictly ascending day order');
    previousDay = tier.fromDay;
  }
}

/** Late surcharge for one activity paid on `paymentDay`; the last tier has no upper bound. */
export function surchargeForDay(tiers: readonly SurchargeTier[], paymentDay: number): Money {
  assertSurchargeTiers(tiers);
  assertDay(paymentDay, 'paymentDay');
  let amount = tiers[0].amount;
  for (const tier of tiers) {
    if (tier.fromDay <= paymentDay) amount = tier.amount;
  }
  return amount;
}

/**
 * The last day of `period` that can be paid without a surcharge, as `YYYY-MM-DD`: the day before the first
 * tier that charges something starts, clamped to the month length. The tiers carry no effective date, so
 * the ones configured now are the ones in force for any month. When no tier ever charges, the whole month
 * is free of surcharge and the answer is its last day. A tier charging from day 1 leaves no free day; the
 * answer is then the 1st.
 */
export function lastDayWithoutSurcharge(tiers: readonly SurchargeTier[], period: Period): string {
  assertSurchargeTiers(tiers);
  assertPeriod(period, 'period');
  const monthLength = daysInMonth(period);
  const charging = tiers.find((tier) => tier.amount > 0);
  const day = charging ? Math.min(Math.max(charging.fromDay - 1, 1), monthLength) : monthLength;
  return `${period}-${String(day).padStart(2, '0')}`;
}

function daysInMonth(period: Period): number {
  return new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0)).getUTCDate();
}

export function assertClassPassRule(rule: ClassPassRule): void {
  assertDay(rule.lastDays, 'lastDays');
  if (!Number.isInteger(rule.disciplinePercent) || rule.disciplinePercent < 0 || rule.disciplinePercent > 100) {
    fail('disciplinePercent', 'Must be a whole percentage between 0 and 100');
  }
}

/**
 * What one class costs on `date` (`YYYY-MM-DD`), or undefined when enrolling by class is not offered that day: it is
 * not one of the last `lastDays` days of the month, or the tariff in force has no class price.
 */
export function classPriceOn(tariffs: readonly Tariff[], rule: ClassPassRule, date: string): Money | undefined {
  assertClassPassRule(rule);
  const period = date.slice(0, 7);
  if (Number(date.slice(8, 10)) <= daysInMonth(period) - rule.lastDays) return undefined;
  return resolveTariff(tariffs, period).classPrice;
}

/** The discipline's part of an amount, rounded half up to whole pesos; the club keeps the rest. */
export function disciplineShare(amount: Money, rule: ClassPassRule): Money {
  return Math.floor((amount * rule.disciplinePercent + 50) / 100);
}

export function assertDeregistrationThreshold(value: number): void {
  if (!Number.isSafeInteger(value) || value < 1) fail('months', 'Must be a whole number of months, at least 1');
}

export function assertProrationRule(rule: ProrationRule): void {
  assertDay(rule.afterDay, 'afterDay');
  if (!Number.isInteger(rule.feePercent) || rule.feePercent < 0 || rule.feePercent > 100) {
    fail('feePercent', 'Must be a whole percentage between 0 and 100');
  }
}

/**
 * One monthly fee owed by a member: the social fee, or one activity fee. Only a NEW member enrolling after
 * `rule.afterDay` pays a reduced share ("media cuota", RN-05), rounded half up to whole pesos, because the
 * month is already half gone. The enrollment fee and the carnet replacement are never passed through here:
 * they buy a membership and a card, not a month.
 */
export function prorateMonthlyFee(fee: Money, rule: ProrationRule, context: ProrationContext): Money {
  assertMoney(fee, 'fee');
  assertProrationRule(rule);
  assertDay(context.enrollmentDay, 'enrollmentDay');
  if (!context.isNewMember || context.enrollmentDay <= rule.afterDay) return fee;
  return Math.floor((fee * rule.feePercent + 50) / 100);
}
