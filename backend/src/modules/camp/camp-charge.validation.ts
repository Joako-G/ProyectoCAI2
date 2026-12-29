import { ValidationError } from '../../shared/errors.js';
import { isRealDate } from '../expenses/expense.validation.js';
import { normalizeDni } from '../members/member.validation.js';
import { parseRequestId } from '../payments/payment.validation.js';
import { PAYMENT_METHODS, type PaymentMethod } from '../payments/payment.types.js';
import { CAMP_DISCOUNTS, type CampChargeQuery, type CampDiscount, type ChargeCampInput } from './camp-charge.types.js';

const MAX_ID_LENGTH = 100;

const asObject = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** Shape check of a charge body. Every invalid field is reported at once. Prices are never taken from the request. */
export function parseCampCharge(body: unknown): ChargeCampInput {
  const record = asObject(body);
  const errors: Record<string, string> = {};

  const enrollmentId = text(record.enrollmentId);
  if (enrollmentId === '' || enrollmentId.length > MAX_ID_LENGTH) errors.enrollmentId = 'Required';

  const method = record.method as PaymentMethod;
  if (!PAYMENT_METHODS.includes(method)) errors.method = `Must be one of ${PAYMENT_METHODS.join(', ')}`;

  const discount = record.discount as CampDiscount;
  if (!CAMP_DISCOUNTS.includes(discount)) errors.discount = `Must be one of ${CAMP_DISCOUNTS.join(', ')}`;
  else if (discount === 'cash' && method !== 'cash') errors.discount = 'The cash discount needs a cash payment';

  let requestId = '';
  try {
    requestId = parseRequestId(record.requestId);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    Object.assign(errors, error.fieldErrors);
  }

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return { enrollmentId, discount, method, requestId };
}

/** A blank filter is no filter. The DNI is normalized like a stored one, and here it must be a whole one. */
export function parseCampChargeQuery(query: unknown): CampChargeQuery {
  const record = asObject(query);
  const result: CampChargeQuery = {};
  const errors: Record<string, string> = {};

  const enrollmentId = text(record.enrollmentId);
  if (enrollmentId !== '') result.enrollmentId = enrollmentId;
  const dniText = text(record.dni);
  if (dniText !== '') {
    const dni = normalizeDni(dniText);
    if (dni) result.dni = dni;
    else errors.dni = 'DNI must have 7 or 8 digits';
  }
  for (const field of ['from', 'to'] as const) {
    const value = text(record[field]);
    if (value === '') continue;
    if (isRealDate(value)) result[field] = value;
    else errors[field] = 'Must be a date as YYYY-MM-DD';
  }

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return result;
}
