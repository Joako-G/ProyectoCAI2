import { newRequestId } from '../../payments/utils/payment-format';
import type { CampDiscountCondition, CampDiscountKind, CampDiscountRule, CampRate, CampRateUnit, CampSeason } from '../types/camp';
import { discountAmountOf } from './camp-rules';

// Mirrors backend/src/modules/camp/camp-season.validation.ts, with the same field keys. The backend stays the source of
// truth; this only gives early feedback. Messages are UI copy (Spanish).

export const MAX_ENTRY_NAME_LENGTH = 40;
export const MAX_ENTRIES = 20;
const MAX_AMOUNT = 9_999_999;
const MAX_DAYS = 365;

/** Form state: every input is text. */
export interface RateValues {
  id: string;
  name: string;
  price: string;
  unit: CampRateUnit;
  days: string;
}

export interface DiscountValues {
  id: string;
  name: string;
  kind: CampDiscountKind;
  value: string;
  condition: CampDiscountCondition;
}

export interface SeasonFormValues {
  startDate: string;
  endDate: string;
  rates: RateValues[];
  discounts: DiscountValues[];
}

/** By the field names of the backend, for example `rates.0.price`. */
export type SeasonFormErrors = Record<string, string>;

export function toFormValues({ startDate, endDate, rates, discounts }: CampSeason): SeasonFormValues {
  return {
    startDate,
    endDate,
    rates: rates.map(({ id, name, price, unit, days }) => ({ id, name, price: String(price), unit, days: days === undefined ? '' : String(days) })),
    discounts: discounts.map(({ id, name, kind, value, condition }) => ({ id, name, kind, value: String(value), condition })),
  };
}

export const newRate = (): RateValues => ({ id: newRequestId(), name: '', price: '', unit: 'daily', days: '' });
export const newDiscount = (): DiscountValues => ({ id: newRequestId(), name: '', kind: 'amount', value: '', condition: 'none' });

/** Digits only: no sign, separators, decimals or exponent. Undefined outside 1 to `max`. */
function parseWhole(text: string, max: number): number | undefined {
  const value = /^\d+$/.test(text) ? Number(text) : 0;
  return value >= 1 && value <= max ? value : undefined;
}

const AMOUNT_MESSAGE = 'Ingrese pesos enteros, de 1 a 9.999.999.';

export function validateSeasonForm(values: SeasonFormValues): { errors: SeasonFormErrors; season?: CampSeason } {
  const errors: SeasonFormErrors = {};
  if (!values.startDate) errors.startDate = 'Elija la fecha de inicio.';
  if (!values.endDate) errors.endDate = 'Elija la fecha de fin.';
  else if (values.startDate && values.endDate <= values.startDate) errors.endDate = 'La fecha de fin debe ser posterior a la de inicio.';

  const checkNames = (list: 'rates' | 'discounts') => {
    const names = values[list].map(({ name }) => name.trim().toLowerCase());
    names.forEach((name, index) => {
      if (name === '') errors[`${list}.${index}.name`] = 'Ingrese un nombre.';
      else if (names.indexOf(name) < index) errors[`${list}.${index}.name`] = 'Ya hay otro con ese nombre.';
    });
  };
  checkNames('rates');
  checkNames('discounts');

  const rates = values.rates.map(({ id, name, price: priceText, unit, days: daysText }, index): CampRate => {
    const price = parseWhole(priceText, MAX_AMOUNT);
    if (price === undefined) errors[`rates.${index}.price`] = AMOUNT_MESSAGE;
    const base = { id, name: name.trim(), price: price ?? 0, unit };
    if (unit !== 'days') return base;
    const days = parseWhole(daysText, MAX_DAYS);
    if (days === undefined) errors[`rates.${index}.days`] = `Ingrese de 1 a ${MAX_DAYS} días.`;
    return { ...base, days };
  });
  const discounts = values.discounts.map(({ id, name, kind, value: text, condition }, index): CampDiscountRule => {
    const value = parseWhole(text, kind === 'percent' ? 100 : MAX_AMOUNT);
    if (value === undefined) errors[`discounts.${index}.value`] = kind === 'percent' ? 'Ingrese un porcentaje entero de 1 a 100.' : AMOUNT_MESSAGE;
    return { id, name: name.trim(), kind, value: value ?? 0, condition };
  });

  if (Object.keys(errors).length > 0) return { errors };
  return { errors, season: { startDate: values.startDate, endDate: values.endDate, rates, discounts } };
}

/** Which prices a discount would leave with nothing to charge. Not an error: the charge does not offer it there. */
export function discountWarning(discount: DiscountValues, rates: readonly RateValues[]): string | undefined {
  const value = parseWhole(discount.value, MAX_AMOUNT);
  if (value === undefined) return undefined;
  if (discount.kind === 'percent') return value === 100 ? 'Con el 100 % no queda importe para cobrar.' : undefined;
  const names = rates.flatMap(({ name, price: priceText, unit }) => {
    const price = parseWhole(priceText, MAX_AMOUNT);
    if (price === undefined || discountAmountOf({ kind: 'amount', value }, price) < price) return [];
    return [`${name.trim() || 'un precio sin nombre'}${unit === 'daily' ? ' (un solo día)' : ''}`];
  });
  return names.length > 0 ? `No se puede usar en: ${names.join(', ')}.` : undefined;
}
