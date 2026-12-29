import type { CampSeason } from '../types/camp';
import type { CampDiscount } from '../types/charge';
import type { CampModality } from '../types/enrollment';

// Mirrors campEndDate (camp-enrollment.validation.ts) and the discount rule (camp-charge.service.ts) of the backend,
// which stays the source of truth: it prices the charge itself.

// Calendar days. "Mes completo" lasts until the end of the calendar month it starts in.
const MODALITY_DAYS: Record<Exclude<CampModality, 'month'>, number> = { week: 7, fortnight: 15 };
const DAY_MS = 86_400_000;
const MODALITY_PRICE = { week: 'weekPrice', fortnight: 'fortnightPrice', month: 'monthPrice' } as const satisfies Record<CampModality, keyof CampSeason>;

export interface CampPeriod {
  /** The last day, inclusive. */
  endsOn: string;
  days: number;
  /** The days of the whole modality, or of the calendar month; more than `days` when the period is shorter. */
  fullDays: number;
}

/** The period from a start date, cut at the season end; undefined without a start date or when it is after the season. */
export function campPeriod(startsOn: string, modality: CampModality, seasonEnd?: string): CampPeriod | undefined {
  const start = new Date(`${startsOn}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || (seasonEnd && startsOn > seasonEnd)) return undefined;
  const end = new Date(start);
  if (modality === 'month') end.setUTCMonth(end.getUTCMonth() + 1, 0);
  else end.setUTCDate(end.getUTCDate() + MODALITY_DAYS[modality] - 1);
  const fullDays = modality === 'month' ? end.getUTCDate() : MODALITY_DAYS[modality];
  const fullEnd = end.toISOString().slice(0, 10);
  const endsOn = seasonEnd && seasonEnd < fullEnd ? seasonEnd : fullEnd;
  return { endsOn, days: (new Date(`${endsOn}T00:00:00Z`).getTime() - start.getTime()) / DAY_MS + 1, fullDays };
}

export function campChargeAmount(season: CampSeason, modality: CampModality, discount: CampDiscount) {
  const listPrice = season[MODALITY_PRICE[modality]];
  const amounts: Record<CampDiscount, number> = {
    none: 0,
    member: season.memberDiscountAmount,
    // Rounded to whole pesos with half going up.
    agreement: Math.floor((listPrice * season.agreementDiscountPercent + 50) / 100),
    cash: season.cashDiscountAmount,
  };
  const discountAmount = amounts[discount];
  return { listPrice, discountAmount, amount: listPrice - discountAmount };
}
