import { NO_DISCOUNT } from '../types/charge';
import type { CampDiscountRule, CampRate, CampSeason } from '../types/camp';

// Mirrors campEndDate and campDays (camp-enrollment.validation.ts) and the amounts (camp-charge.service.ts) of the
// backend, which stays the source of truth: it prices the charge itself.

const DAY_MS = 86_400_000;

export interface CampPeriod {
  /** The last day, inclusive. */
  endsOn: string;
  days: number;
  /** The days of the whole price, or of the calendar month; more than `days` when the period is shorter. */
  fullDays: number;
}

/**
 * The period a price covers from a start date, cut at the season end. Undefined without a start date, when it is after
 * the season, and for a price per day, whose last day is picked by hand.
 */
export function campPeriod(startsOn: string, rate: Pick<CampRate, 'unit' | 'days'>, seasonEnd?: string): CampPeriod | undefined {
  const start = new Date(`${startsOn}T00:00:00Z`);
  if (rate.unit === 'daily' || Number.isNaN(start.getTime()) || (seasonEnd && startsOn > seasonEnd)) return undefined;
  const days = rate.days ?? 1;
  const end = new Date(start);
  if (rate.unit === 'month') end.setUTCMonth(end.getUTCMonth() + 1, 0);
  else end.setUTCDate(end.getUTCDate() + days - 1);
  const fullEnd = end.toISOString().slice(0, 10);
  const endsOn = seasonEnd && seasonEnd < fullEnd ? seasonEnd : fullEnd;
  return { endsOn, days: (Date.parse(endsOn) - start.getTime()) / DAY_MS + 1, fullDays: rate.unit === 'month' ? end.getUTCDate() : days };
}

export function isWeekend(date: string): boolean {
  return [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
}

/** The days from Monday to Friday of a stay, both ends included: what a price per day charges. */
export function campDays(startsOn: string, endsOn: string): number {
  let days = 0;
  for (let time = Date.parse(startsOn); time <= Date.parse(endsOn); time += DAY_MS) {
    if (!isWeekend(new Date(time).toISOString().slice(0, 10))) days += 1;
  }
  return days;
}

export function listPriceOf(rate: CampRate, { startsOn, endsOn }: { startsOn: string; endsOn: string }): number {
  return rate.unit === 'daily' ? rate.price * campDays(startsOn, endsOn) : rate.price;
}

/** A percentage is rounded to whole pesos with half going up. */
export function discountAmountOf({ kind, value }: Pick<CampDiscountRule, 'kind' | 'value'>, listPrice: number): number {
  return kind === 'amount' ? value : Math.floor((listPrice * value + 50) / 100);
}

/** What a stay costs with a discount; undefined when the season no longer has its price. */
export function campChargeAmount(season: CampSeason, stay: { modality: string; startsOn: string; endsOn: string }, discount: string) {
  const rate = season.rates.find(({ id }) => id === stay.modality);
  if (!rate) return undefined;
  const listPrice = listPriceOf(rate, stay);
  const rule = discount === NO_DISCOUNT ? undefined : season.discounts.find(({ id }) => id === discount);
  const discountAmount = rule ? discountAmountOf(rule, listPrice) : 0;
  return { listPrice, discountAmount, amount: listPrice - discountAmount };
}
