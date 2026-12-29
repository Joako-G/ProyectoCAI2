import { MAX_MONEY } from '../../../utils/input-limits';
import type { CampSeason } from '../types/camp';

// Mirrors backend/src/modules/camp/camp-season.validation.ts. The backend stays the source of truth; this only gives
// early feedback. Messages are UI copy (Spanish).

/** Form state: every input is text. */
export type SeasonFormValues = Record<keyof CampSeason, string>;
export type SeasonFormErrors = Partial<Record<keyof CampSeason, string>>;

type MoneyField = 'weekPrice' | 'fortnightPrice' | 'monthPrice' | 'memberDiscountAmount' | 'cashDiscountAmount';

const MONEY_FIELDS: readonly MoneyField[] = ['weekPrice', 'fortnightPrice', 'monthPrice', 'memberDiscountAmount', 'cashDiscountAmount'];

export function toFormValues(season: CampSeason): SeasonFormValues {
  return Object.fromEntries(Object.entries(season).map(([name, value]) => [name, String(value)])) as SeasonFormValues;
}

/** Digits only: no sign, separators, decimals or exponent. */
const parseWhole = (text: string): number | undefined => (/^\d+$/.test(text) ? Number(text) : undefined);

export function validateSeasonForm(values: SeasonFormValues): { errors: SeasonFormErrors; season?: CampSeason } {
  const errors: SeasonFormErrors = {};
  if (!values.startDate) errors.startDate = 'Elegí la fecha de inicio.';
  if (!values.endDate) errors.endDate = 'Elegí la fecha de fin.';
  else if (values.startDate && values.endDate <= values.startDate) errors.endDate = 'La fecha de fin debe ser posterior a la de inicio.';

  const amounts = {} as Record<MoneyField, number>;
  for (const name of MONEY_FIELDS) {
    const amount = parseWhole(values[name]);
    if (amount === undefined || amount <= 0 || amount > MAX_MONEY) errors[name] = 'Ingresá un monto entero en pesos, mayor que cero.';
    else amounts[name] = amount;
  }
  for (const name of ['memberDiscountAmount', 'cashDiscountAmount'] as const) {
    if (!errors[name] && [amounts.weekPrice, amounts.fortnightPrice, amounts.monthPrice].some((price) => amounts[name] >= price)) {
      errors[name] = 'El descuento debe ser menor que cada precio.';
    }
  }

  const percent = parseWhole(values.agreementDiscountPercent);
  if (percent === undefined || percent < 1 || percent > 100) errors.agreementDiscountPercent = 'Ingresá un porcentaje entero entre 1 y 100.';

  if (Object.keys(errors).length > 0) return { errors };
  return {
    errors,
    season: { startDate: values.startDate, endDate: values.endDate, ...amounts, agreementDiscountPercent: percent! },
  };
}
