import { ValidationError } from '../../shared/errors.js';
import { MAX_AMOUNT } from '../../shared/limits.js';
import { MAX_NAME_LENGTH } from '../disciplines/discipline.validation.js';
import { isRealDate } from '../expenses/expense.validation.js';
import { parseRequestId } from '../payments/payment.validation.js';
import { PAYMENT_METHODS, type PaymentMethod } from '../payments/payment.types.js';
import type { AgreementInput, ChargeRentalInput, RentalChargeQuery, SpaceInput, TenantInput } from './rental.types.js';

export { parseAnnulReason } from '../trialclasses/trial-class.validation.js';

export const MAX_CONTACT_LENGTH = 200;
export const MAX_TRANSFER_REFERENCE_LENGTH = 100;
const MAX_ID_LENGTH = 100;
const AMOUNT_MESSAGE = `Must be a whole number of pesos between 1 and ${MAX_AMOUNT}`;
const PERIOD_MESSAGE = 'Must be a month as YYYY-MM';
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ValidationError({ body: 'Must be a JSON object' });
  }
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Every invalid field is reported at once. */
function finish<T>(errors: Record<string, string>, value: T): T {
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return value;
}

function name(record: Record<string, unknown>, errors: Record<string, string>): string {
  const value = text(record.name);
  if (value === '') errors.name = 'Name is required';
  else if (value.length > MAX_NAME_LENGTH) errors.name = `Name must be at most ${MAX_NAME_LENGTH} characters`;
  return value;
}

function id(record: Record<string, unknown>, field: string, errors: Record<string, string>): string {
  const value = text(record[field]);
  if (value === '' || value.length > MAX_ID_LENGTH) errors[field] = 'Required';
  return value;
}

function isWholeAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= MAX_AMOUNT;
}

export function isPeriod(value: unknown): value is string {
  return typeof value === 'string' && PERIOD.test(value);
}

export function parseSpaceBody(body: unknown): SpaceInput {
  const errors: Record<string, string> = {};
  return finish(errors, { name: name(asRecord(body), errors) });
}

/** The tax id is a CUIT (11 digits) or a DNI (7 or 8): free text on the way in, digits only once stored. */
export function parseTenantBody(body: unknown): TenantInput {
  const record = asRecord(body);
  const errors: Record<string, string> = {};
  const tenantName = name(record, errors);

  let contact = '';
  if (record.contact !== undefined && record.contact !== null) {
    if (typeof record.contact !== 'string') errors.contact = 'Must be text';
    else if (record.contact.trim().length > MAX_CONTACT_LENGTH) errors.contact = `Contact must be at most ${MAX_CONTACT_LENGTH} characters`;
    else contact = record.contact.trim();
  }

  let taxId = '';
  if (record.taxId !== undefined && record.taxId !== null && text(record.taxId) !== '') {
    const digits = typeof record.taxId === 'string' ? record.taxId.replace(/[\s.\-/]/g, '') : '';
    if (!/^\d+$/.test(digits) || ![7, 8, 11].includes(digits.length)) errors.taxId = 'Must be a DNI (7 or 8 digits) or a CUIT (11 digits)';
    else taxId = digits;
  }

  return finish(errors, { name: tenantName, ...(contact ? { contact } : {}), ...(taxId ? { taxId } : {}) });
}

export function parseAgreementCreateBody(body: unknown): AgreementInput {
  const record = asRecord(body);
  const errors: Record<string, string> = {};
  const tenantId = id(record, 'tenantId', errors);
  const spaceId = id(record, 'spaceId', errors);
  if (!isWholeAmount(record.monthlyAmount)) errors.monthlyAmount = AMOUNT_MESSAGE;
  return finish(errors, { tenantId, spaceId, monthlyAmount: record.monthlyAmount as number });
}

/** Only the amount of an agreement can change: another tenant or space is another agreement. */
export function parseAgreementUpdateBody(body: unknown): { monthlyAmount: number } {
  const { monthlyAmount } = asRecord(body);
  if (!isWholeAmount(monthlyAmount)) throw new ValidationError({ monthlyAmount: AMOUNT_MESSAGE });
  return { monthlyAmount };
}

/**
 * Shape check of a charge body: whatever needs the clock (the allowed months, a transfer date in the future) and the
 * catalog (the agreement's amount) is the service's. Transfer details are only allowed on a transfer.
 */
export function parseChargeBody(body: unknown): ChargeRentalInput {
  const record = asRecord(body);
  const errors: Record<string, string> = {};
  const tenantId = id(record, 'tenantId', errors);
  const spaceId = id(record, 'spaceId', errors);

  if (!isPeriod(record.period)) errors.period = PERIOD_MESSAGE;

  const amount = record.amount;
  if (amount !== undefined && amount !== null && !isWholeAmount(amount)) errors.amount = AMOUNT_MESSAGE;

  const method = record.method as PaymentMethod;
  if (!PAYMENT_METHODS.includes(method)) errors.method = `Must be one of ${PAYMENT_METHODS.join(', ')}`;
  const transfer = method === 'transfer';

  let transferReference = '';
  if (record.transferReference !== undefined && record.transferReference !== null) {
    if (typeof record.transferReference !== 'string') errors.transferReference = 'Must be text';
    else if (!transfer && record.transferReference.trim() !== '') errors.transferReference = 'Only a transfer has a bank reference';
    else if (record.transferReference.trim().length > MAX_TRANSFER_REFERENCE_LENGTH) {
      errors.transferReference = `Must be at most ${MAX_TRANSFER_REFERENCE_LENGTH} characters`;
    } else transferReference = record.transferReference.trim();
  }

  let transferDate = '';
  if (record.transferDate !== undefined && record.transferDate !== null && record.transferDate !== '') {
    if (typeof record.transferDate !== 'string' || !isRealDate(record.transferDate)) errors.transferDate = 'Must be a date as YYYY-MM-DD';
    else if (!transfer) errors.transferDate = 'Only a transfer has a transfer date';
    else transferDate = record.transferDate;
  }

  let requestId = '';
  try {
    requestId = parseRequestId(record.requestId);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    Object.assign(errors, error.fieldErrors);
  }

  return finish(errors, {
    tenantId,
    spaceId,
    period: record.period as string,
    ...(typeof amount === 'number' ? { amount } : {}),
    method,
    ...(transferReference ? { transferReference } : {}),
    ...(transferDate ? { transferDate } : {}),
    requestId,
  });
}

/** A blank filter is no filter; a period filter must be a month. */
export function parseListQuery(query: unknown): RentalChargeQuery {
  const record = (typeof query === 'object' && query !== null ? query : {}) as Record<string, unknown>;
  const result: RentalChargeQuery = {};
  const tenantId = text(record.tenantId);
  if (tenantId !== '') result.tenantId = tenantId;
  const spaceId = text(record.spaceId);
  if (spaceId !== '') result.spaceId = spaceId;
  const period = text(record.period);
  if (period !== '') {
    if (!isPeriod(period)) throw new ValidationError({ period: PERIOD_MESSAGE });
    result.period = period;
  }
  return result;
}
