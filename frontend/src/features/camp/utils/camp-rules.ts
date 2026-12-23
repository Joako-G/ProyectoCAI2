import type { CampSeason } from '../types/camp';
import type { CampDiscount } from '../types/charge';
import type { CampModality } from '../types/enrollment';

// Mirrors campEndDate (camp-enrollment.validation.ts) and the discount rule (camp-charge.service.ts) of the backend,
// which stays the source of truth: it prices the charge itself.

const MODALITY_DAYS: Record<CampModality, number> = { fortnight: 15, month: 30 };

/** The last day of the period, inclusive; empty while there is no start date. */
export function campEndDate(startsOn: string, modality: CampModality): string {
  const date = new Date(`${startsOn}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  date.setUTCDate(date.getUTCDate() + MODALITY_DAYS[modality] - 1);
  return date.toISOString().slice(0, 10);
}

export function campChargeAmount(season: CampSeason, modality: CampModality, discount: CampDiscount) {
  const listPrice = modality === 'fortnight' ? season.fortnightPrice : season.monthPrice;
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
