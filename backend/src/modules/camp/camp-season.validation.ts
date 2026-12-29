import { ValidationError } from '../../shared/errors.js';
import { isRealDate } from '../expenses/expense.validation.js';
import type { CampSeason } from './camp-season.types.js';

/** The same cap as every money field of the screens: ten digits. */
const MAX_AMOUNT = 9_999_999_999;

const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_AMOUNT;

/** Validates the body of `PUT /season`, reporting every wrong field at once, and keeps only the known fields. */
export function parseCampSeason(body: unknown): CampSeason {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new ValidationError({ body: 'Must be a JSON object' });
  }
  const record = body as Record<string, unknown>;
  const errors: Record<string, string> = {};

  for (const field of ['startDate', 'endDate'] as const) {
    const value = record[field];
    if (typeof value !== 'string' || !isRealDate(value)) errors[field] = 'Must be a date as YYYY-MM-DD';
  }
  if (!errors.startDate && !errors.endDate && (record.endDate as string) <= (record.startDate as string)) {
    errors.endDate = 'Must be after the start date';
  }

  for (const field of ['weekPrice', 'fortnightPrice', 'monthPrice', 'memberDiscountAmount', 'cashDiscountAmount'] as const) {
    if (!isAmount(record[field])) errors[field] = `Must be a positive whole number of at most ${MAX_AMOUNT}`;
  }
  for (const field of ['memberDiscountAmount', 'cashDiscountAmount'] as const) {
    const tooLarge = [record.weekPrice, record.fortnightPrice, record.monthPrice].some((price) => isAmount(price) && (record[field] as number) >= price);
    if (!errors[field] && tooLarge) errors[field] = 'Must be smaller than each price';
  }

  const percent = record.agreementDiscountPercent;
  if (typeof percent !== 'number' || !Number.isInteger(percent) || percent < 1 || percent > 100) {
    errors.agreementDiscountPercent = 'Must be a whole percentage from 1 to 100';
  }

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  const { startDate, endDate, weekPrice, fortnightPrice, monthPrice, memberDiscountAmount, agreementDiscountPercent, cashDiscountAmount } =
    record as unknown as CampSeason;
  return { startDate, endDate, weekPrice, fortnightPrice, monthPrice, memberDiscountAmount, agreementDiscountPercent, cashDiscountAmount };
}
