import type { ClassPassRule, ProrationRule, SurchargeTier, Tariff } from '../types/pricing';

// Mirrors backend/src/modules/payments/pricing.ts and pricing-config.service.ts. The backend stays the
// source of truth; this only gives early feedback. Messages are UI copy (Spanish).

const MAX_DAY = 31;
const WHOLE_NUMBER = /^\d+$/;
const MONEY_ERROR = 'Ingrese un monto entero en pesos.';

/** Parses digits only: no sign, decimals, or exponent. Returns undefined when it is not a safe whole number. */
function parseWhole(text: string): number | undefined {
  const trimmed = text.trim();
  if (!WHOLE_NUMBER.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : undefined;
}

/** The club-local current month as `YYYY-MM`. */
export function currentMonth(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export interface TierRow {
  fromDay: string;
  amount: string;
}

export function validateTiers(rows: TierRow[]): { tiers?: SurchargeTier[]; error?: string } {
  if (rows.length === 0) return { error: 'Agregue al menos un tramo.' };
  const tiers: SurchargeTier[] = [];
  for (const row of rows) {
    const fromDay = parseWhole(row.fromDay);
    const amount = parseWhole(row.amount);
    if (fromDay === undefined || amount === undefined) {
      return { error: 'Complete cada tramo con números enteros, sin decimales.' };
    }
    tiers.push({ fromDay, amount });
  }
  if (tiers[0].fromDay !== 1) return { error: 'El primer tramo debe empezar el día 1.' };
  if (tiers.some(({ fromDay }) => fromDay < 1 || fromDay > MAX_DAY)) {
    return { error: `Los días deben estar entre 1 y ${MAX_DAY}.` };
  }
  if (tiers.some(({ fromDay }, index) => index > 0 && fromDay <= tiers[index - 1].fromDay)) {
    return { error: 'Los días deben ir en orden estrictamente creciente.' };
  }
  return { tiers };
}

export interface ProrationValues {
  afterDay: string;
  feePercent: string;
}

export function validateProration(values: ProrationValues): { errors: Partial<Record<keyof ProrationValues, string>>; rule?: ProrationRule } {
  const afterDay = parseWhole(values.afterDay);
  const feePercent = parseWhole(values.feePercent);
  const errors: Partial<Record<keyof ProrationValues, string>> = {};
  if (afterDay === undefined || afterDay < 1 || afterDay > MAX_DAY) {
    errors.afterDay = `Ingrese un día entero entre 1 y ${MAX_DAY}.`;
  }
  if (feePercent === undefined || feePercent > 100) {
    errors.feePercent = 'Ingrese un porcentaje entero entre 0 y 100.';
  }
  if (afterDay === undefined || feePercent === undefined || Object.keys(errors).length > 0) return { errors };
  return { errors, rule: { afterDay, feePercent } };
}

export interface ClassPassValues {
  lastDays: string;
  disciplinePercent: string;
}

export function validateClassPass(values: ClassPassValues): { errors: Partial<Record<keyof ClassPassValues, string>>; rule?: ClassPassRule } {
  const lastDays = parseWhole(values.lastDays);
  const disciplinePercent = parseWhole(values.disciplinePercent);
  const errors: Partial<Record<keyof ClassPassValues, string>> = {};
  if (lastDays === undefined || lastDays < 1 || lastDays > MAX_DAY) {
    errors.lastDays = `Ingrese una cantidad entera de días entre 1 y ${MAX_DAY}.`;
  }
  if (disciplinePercent === undefined || disciplinePercent > 100) {
    errors.disciplinePercent = 'Ingrese un porcentaje entero entre 0 y 100.';
  }
  if (lastDays === undefined || disciplinePercent === undefined || Object.keys(errors).length > 0) return { errors };
  return { errors, rule: { lastDays, disciplinePercent } };
}

export function validateDeregistrationThreshold(text: string): { months?: number; error?: string } {
  const months = parseWhole(text);
  if (months === undefined || months < 1) return { error: 'Ingrese una cantidad entera de meses, de 1 en adelante.' };
  return { months };
}

export type MoneyField = 'enrollment' | 'socialFee' | 'activityFee' | 'carnetReplacement' | 'classPrice';

export const MONEY_FIELDS: ReadonlyArray<{ name: MoneyField; label: string; optional?: true; hint?: string }> = [
  { name: 'enrollment', label: 'Matrícula' },
  { name: 'socialFee', label: 'Cuota social' },
  { name: 'activityFee', label: 'Cuota por actividad' },
  { name: 'carnetReplacement', label: 'Reposición de carnet' },
  { name: 'classPrice', label: 'Precio por clase (opcional)', optional: true, hint: 'Para socios nuevos que ingresan a fin de mes. Vacío: no se ofrece.' },
];

/** Form state: every input is text. */
export type TariffFormValues = Record<MoneyField | 'effectiveFrom', string>;

export function validateTariffForm(
  values: TariffFormValues,
  month: string,
): { errors: Partial<Record<keyof TariffFormValues, string>>; tariff?: Tariff } {
  const errors: Partial<Record<keyof TariffFormValues, string>> = {};
  if (!values.effectiveFrom) errors.effectiveFrom = 'Elija el mes desde el cual rige la tarifa.';
  else if (values.effectiveFrom < month) errors.effectiveFrom = 'Elija el mes actual o uno posterior.';

  const amounts = {} as Record<Exclude<MoneyField, 'classPrice'>, number> & { classPrice?: number };
  for (const { name, optional } of MONEY_FIELDS) {
    if (optional && values[name].trim() === '') continue;
    const amount = parseWhole(values[name]);
    if (amount === undefined) errors[name] = MONEY_ERROR;
    // A free class is not a price; an empty field is how the club stops offering them.
    else if (optional && amount === 0) errors[name] = 'Ingrese un monto mayor a cero, o deje el campo vacío.';
    else amounts[name] = amount;
  }
  if (Object.keys(errors).length > 0) return { errors };
  return { errors, tariff: { effectiveFrom: values.effectiveFrom, ...amounts } };
}
