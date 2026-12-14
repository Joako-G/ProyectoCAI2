// Mirrors backend/src/shared/email.ts and the phone rule of backend/src/modules/members/member.validation.ts.
// The backend stays the source of truth; this only gives early feedback.

// Local part: letters, digits and . _ % + - with no leading, trailing or consecutive dots.
// Domain: labels of letters, digits and hyphens (never at either end) separated by single dots,
// ending in a top-level label of at least two letters.
const EMAIL = /^[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;

/** Whether `value`, already trimmed, is a well-formed email address. Length limits belong to each caller. */
export function isValidEmail(value: string): boolean {
  return EMAIL.test(value);
}

/**
 * The compact ten digits of an Argentine national phone (area code + number, no 0, no 15, no +54), or `undefined`.
 * Spaces, dashes and parentheses are separators and are dropped before counting.
 */
export function normalizePhone(value: string): string | undefined {
  const compact = value.replace(/[\s\-()]/g, '');
  return /^\d{10}$/.test(compact) ? compact : undefined;
}
