import { ValidationError } from '../../shared/errors.js';
import type { ChargeConcept } from './charge.types.js';
import type { ClassSelection, PaymentMethod, RegistrationRequest } from './payment.types.js';

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ValidationError({ body: 'Must be a JSON object' });
  }
  return value as Record<string, unknown>;
}

function parseMemberId(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') throw new ValidationError({ memberId: 'Required' });
  return value.trim();
}

function parseRegistration(value: unknown): RegistrationRequest | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError({ registration: 'Must be a JSON object' });
  }
  // Any enrollmentDate sent is dropped: the service uses the club-local day the payment is taken.
  return {};
}

export const REQUEST_ID_MIN = 8;
export const REQUEST_ID_MAX = 100;

/**
 * Shape check of an idempotency key: trimmed text of 8 to 100 characters. It does not decide whether the key
 * is required: the HTTP body parser (`parseRegisterBody`) requires it, while the service treats it as optional.
 */
export function parseRequestId(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < REQUEST_ID_MIN || text.length > REQUEST_ID_MAX) {
    throw new ValidationError({ requestId: `Required, ${REQUEST_ID_MIN} to ${REQUEST_ID_MAX} characters` });
  }
  return text;
}

export interface PreviewBody {
  memberId: string;
  concepts: ChargeConcept[];
  registration?: RegistrationRequest;
}

export interface RegisterBody extends PreviewBody {
  method: PaymentMethod;
  requestId: string;
}

// Only the fields the service reads are picked, so amounts, totals or actors in the body are never seen.
// Concept values are passed through as-is: the charge calculation rejects anything that is not valid.
export function parsePreviewBody(body: unknown): PreviewBody {
  const record = asRecord(body);
  const registration = parseRegistration(record.registration);
  return {
    memberId: parseMemberId(record.memberId),
    concepts: record.concepts as ChargeConcept[],
    ...(registration ? { registration } : {}),
  };
}

// The list is passed through; the service rejects anything that is not a list of distinct discipline ids.
// `classes` is present when the secretary chose to charge by class instead of the month.
// `scholarshipTypeId` is the scholarship the new member is about to be granted.
export function parseEnrollmentPreviewBody(body: unknown): { disciplineIds: string[]; classes?: ClassSelection[]; scholarshipTypeId?: string } {
  const { disciplineIds, classes, scholarshipTypeId } = asRecord(body);
  if (scholarshipTypeId !== undefined && (typeof scholarshipTypeId !== 'string' || scholarshipTypeId === '')) {
    throw new ValidationError({ scholarshipTypeId: 'Must be text' });
  }
  return {
    disciplineIds: disciplineIds as string[],
    ...(classes === undefined ? {} : { classes: classes as ClassSelection[] }),
    ...(scholarshipTypeId === undefined ? {} : { scholarshipTypeId }),
  };
}

// `method` is passed through; the service rejects anything that is not a known payment method.
export function parseRegisterBody(body: unknown): RegisterBody {
  return { ...parsePreviewBody(body), method: asRecord(body).method as PaymentMethod, requestId: parseRequestId(asRecord(body).requestId) };
}

// `reason` is passed through; the service requires non-blank text of a bounded length.
export function parseAnnulBody(body: unknown): { reason: string } {
  return { reason: asRecord(body).reason as string };
}

// `disciplineId` and `period` are passed through; the service requires non-blank text and a valid month.
// An absent `period` means the current month, which is what the screen sends for an unmarked running month.
export function parseActivityPauseBody(body: unknown): { disciplineId: string; period?: string } {
  const record = asRecord(body);
  return {
    disciplineId: record.disciplineId as string,
    ...(record.period === undefined ? {} : { period: record.period as string }),
  };
}

/**
 * A receipt number in the path: digits only, so `abc` or `1.5` is a 400 rather than a lookup. At most 15
 * digits keeps the value below Number.MAX_SAFE_INTEGER (16 digits), so the conversion is exact.
 */
export function parseReceiptNumber(value: string): number {
  if (!/^\d{1,15}$/.test(value)) throw new ValidationError({ receiptNumber: 'Must be a whole number' });
  return Number(value);
}
