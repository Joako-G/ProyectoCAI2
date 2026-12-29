import type { CampSeason } from '../types/camp';
import type { CampDiscount } from '../types/charge';
import type { CampModality } from '../types/enrollment';

// Mirrors campEndDate (camp-enrollment.validation.ts) and the discount rule (camp-charge.service.ts) of the backend,
// which stays the source of truth: it prices the charge itself.

const MODALITY_DAYS: Record<CampModality, number> = { week: 7, fortnight: 15, month: 30 };
const MODALITY_PRICE = { week: 'weekPrice', fortnight: 'fortnightPrice', month: 'monthPrice' } as const satisfies Record<CampModality, keyof CampSeason>;

export interface CampPeriod {
  /** The last day, inclusive. */
  endsOn: string;
  days: number;
  /** The days of the whole modality; more than `days` when the season ends first. */
  fullDays: number;
}

/** The period from a start date, cut at the season end; undefined without a start date or when it is after the season. */
export function campPeriod(startsOn: string, modality: CampModality, seasonEnd?: string): CampPeriod | undefined {
  const start = new Date(`${startsOn}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || (seasonEnd && startsOn > seasonEnd)) return undefined;
  const fullDays = MODALITY_DAYS[modality];
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + fullDays - 1);
  const fullEnd = end.toISOString().slice(0, 10);
  if (!seasonEnd || fullEnd <= seasonEnd) return { endsOn: fullEnd, days: fullDays, fullDays };
  const days = (new Date(`${seasonEnd}T00:00:00Z`).getTime() - start.getTime()) / 86_400_000 + 1;
  return { endsOn: seasonEnd, days, fullDays };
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
