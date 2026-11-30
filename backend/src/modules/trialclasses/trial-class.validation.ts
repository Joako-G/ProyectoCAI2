import { ValidationError } from '../../shared/errors.js';
import { MAX_NAME_LENGTH, normalizeDni } from '../members/member.validation.js';
import { parseRequestId } from '../payments/payment.validation.js';
import { PAYMENT_METHODS, type PaymentMethod } from '../payments/payment.types.js';
import type { ChargeTrialClassInput, TrialClassQuery } from './trial-class.types.js';

export const MAX_REASON_LENGTH = 500;
const MAX_ID_LENGTH = 100;
const DNI_MESSAGE = 'DNI must have 7 or 8 digits';

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ValidationError({ body: 'Must be a JSON object' });
  }
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Shape check of a charge body. Every invalid field is reported at once; the person is typed in, never looked up here. */
export function parseChargeBody(body: unknown): ChargeTrialClassInput {
  const record = asRecord(body);
  const errors: Record<string, string> = {};

  const dni = normalizeDni(text(record.dni));
  if (!dni) errors.dni = DNI_MESSAGE;

  const name = (field: 'firstName' | 'lastName', label: string): string => {
    const value = text(record[field]);
    if (value === '') errors[field] = `${label} is required`;
    else if (value.length > MAX_NAME_LENGTH) errors[field] = `${label} must be at most ${MAX_NAME_LENGTH} characters`;
    return value;
  };
  const firstName = name('firstName', 'First name');
  const lastName = name('lastName', 'Last name');

  const disciplineId = text(record.disciplineId);
  if (disciplineId === '' || disciplineId.length > MAX_ID_LENGTH) errors.disciplineId = 'Required';

  const method = record.method as PaymentMethod;
  if (!PAYMENT_METHODS.includes(method)) errors.method = `Must be one of ${PAYMENT_METHODS.join(', ')}`;

  let requestId = '';
  try {
    requestId = parseRequestId(record.requestId);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    Object.assign(errors, error.fieldErrors);
  }

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return { dni: dni!, firstName, lastName, disciplineId, method, requestId };
}

/** The reason is required, trimmed and bounded. It is free text and never reaches the audit log. */
export function parseAnnulReason(value: unknown): string {
  const reason = text(value);
  if (reason === '') throw new ValidationError({ reason: 'Required' });
  if (reason.length > MAX_REASON_LENGTH) throw new ValidationError({ reason: `Must be at most ${MAX_REASON_LENGTH} characters` });
  return reason;
}

/** A blank filter is no filter; a DNI filter is normalized like a charged one, and one that cannot be a DNI is an error. */
export function parseListQuery(query: unknown): TrialClassQuery {
  const record = (typeof query === 'object' && query !== null ? query : {}) as Record<string, unknown>;
  const result: TrialClassQuery = {};
  const dniText = text(record.dni);
  if (dniText !== '') {
    const dni = normalizeDni(dniText);
    if (!dni) throw new ValidationError({ dni: DNI_MESSAGE });
    result.dni = dni;
  }
  const disciplineId = text(record.disciplineId);
  if (disciplineId !== '') result.disciplineId = disciplineId;
  return result;
}
