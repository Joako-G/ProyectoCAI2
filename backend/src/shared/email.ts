// Local part: letters, digits and . _ % + - with no leading, trailing or consecutive dots.
// Domain: labels of letters, digits and hyphens (never at either end) separated by single dots,
// ending in a top-level label of at least two letters.
// The frontend keeps the same pattern in frontend/src/utils/contact-format.ts. Keep both in sync.
const EMAIL = /^[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;

/** Whether `value`, already trimmed, is a well-formed email address. Length limits belong to each caller. */
export function isValidEmailFormat(value: string): boolean {
  return EMAIL.test(value);
}
