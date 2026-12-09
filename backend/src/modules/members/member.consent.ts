import { ValidationError } from '../../shared/errors.js';
import { CONSENT_FORMS, type ConsentForm, type ConsentInput, type MemberConsent } from './member.types.js';

// The version id of the Spanish consent text the registration screen shows (frontend/src/features/members/consent/consent-text.ts
// carries the same id). A virtual consent is stored with the version the member accepted, so a later text never rewrites
// what earlier members accepted. Change both ids together when the text changes (RNF-09).
export const CURRENT_CONSENT_TEXT_VERSION = 'draft-2026-11';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function fail(message: string): never {
  throw new ValidationError({ consent: message });
}

/**
 * Checks the consent a secretary sends and returns the form and the day it was given. A virtual consent needs the
 * current text version and that it was accepted, and is given today; a paper consent needs the date on the signed
 * form, which cannot be in the future. Anything else is refused with a `consent` field error.
 */
export function validateConsentInput(raw: unknown, today: string): { form: ConsentForm; textVersion?: string; givenOn: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) fail('Consent is required');
  const input = raw as Partial<Record<keyof ConsentInput, unknown>>;
  const form = input.form;
  if (!CONSENT_FORMS.includes(form as ConsentForm)) fail(`Consent form must be one of: ${CONSENT_FORMS.join(', ')}`);

  if (form === 'virtual') {
    if (input.textVersion !== CURRENT_CONSENT_TEXT_VERSION) fail('Consent text version is not the current one');
    if (input.accepted !== true) fail('The member must accept the consent text');
    return { form, textVersion: CURRENT_CONSENT_TEXT_VERSION, givenOn: today };
  }

  const givenOn = typeof input.givenOn === 'string' ? input.givenOn.trim() : '';
  if (!isRealDate(givenOn)) fail('The date of the signed consent must be a valid date (YYYY-MM-DD)');
  if (givenOn > today) fail('The date of the signed consent cannot be in the future');
  return { form: 'paper', givenOn };
}

export function buildConsent(input: ReturnType<typeof validateConsentInput>, recordedBy: string, recordedAt: string): MemberConsent {
  return { ...input, recordedBy, recordedAt };
}
