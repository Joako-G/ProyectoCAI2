import type { ConsentInput, MemberConsent } from '../types/member';
import { formatIsoDate } from '../utils/member-format';
import { CONSENT_TEXT_VERSION } from './consent-text';

/** What the secretary has chosen so far; `form` is empty until one of the two options is picked. */
export interface ConsentDraft {
  form: 'virtual' | 'paper' | '';
  /** The member read the text and accepts it (virtual only). */
  accepted: boolean;
  /** Date on the signed paper (`YYYY-MM-DD`); starts as today. */
  givenOn: string;
}

export function emptyConsentDraft(today: string): ConsentDraft {
  return { form: '', accepted: false, givenOn: today };
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export interface ConsentValidation {
  /** Spanish message, present when the draft cannot be sent. */
  error?: string;
  input?: ConsentInput;
}

// Mirrors validateConsentInput in backend/src/modules/members/member.consent.ts; the server stays the source of truth.
export function validateConsentDraft(draft: ConsentDraft, today: string): ConsentValidation {
  if (draft.form === '') return { error: 'Elegí cómo se dio el consentimiento.' };
  if (draft.form === 'virtual') {
    if (!draft.accepted) return { error: 'Marcá que el socio leyó la información y presta su consentimiento.' };
    return { input: { form: 'virtual', textVersion: CONSENT_TEXT_VERSION, accepted: true } };
  }
  const givenOn = draft.givenOn.trim();
  if (!isRealDate(givenOn)) return { error: 'Ingresá la fecha de firma.' };
  if (givenOn > today) return { error: 'La fecha de firma no puede ser futura.' };
  return { input: { form: 'paper', givenOn } };
}

const SERVER_CONSENT_MESSAGES: Record<string, string> = {
  'Consent is required': 'Elegí cómo se dio el consentimiento.',
  'Consent text version is not the current one': 'El texto del consentimiento cambió. Recargá la página e intentá de nuevo.',
  'The member must accept the consent text': 'Marcá que el socio leyó la información y presta su consentimiento.',
  'The date of the signed consent must be a valid date (YYYY-MM-DD)': 'Ingresá una fecha de firma válida.',
  'The date of the signed consent cannot be in the future': 'La fecha de firma no puede ser futura.',
  'The member already has a consent': 'El socio ya tiene un consentimiento registrado.',
};

/** Spanish text of a backend consent message; the English ones are never shown. */
export function describeConsentError(message: string): string {
  if (message.startsWith('Consent form must be one of')) return 'Elegí cómo se dio el consentimiento.';
  return SERVER_CONSENT_MESSAGES[message] ?? 'Revisá el consentimiento.';
}

/** The field errors of a failed save with the consent message in Spanish; the other messages are left as they are. */
export function localizeConsentError(fieldErrors: Record<string, string>): Record<string, string> {
  const message = fieldErrors.consent;
  return message === undefined ? fieldErrors : { ...fieldErrors, consent: describeConsentError(message) };
}

/** `virtual (09/12/2026)` or `en papel (firmado el 20/09/2026)`. */
export function describeConsent(consent: MemberConsent): string {
  const date = formatIsoDate(consent.givenOn);
  return consent.form === 'virtual' ? `virtual (${date})` : `en papel (firmado el ${date})`;
}
