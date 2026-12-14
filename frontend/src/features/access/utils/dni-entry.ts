import { ApiError } from '../../members/services/members-api';
import { dniChars } from '../../../utils/input-limits';
import { KIOSK_TEXT } from './kiosk-texts';

/** A DNI has 7 or 8 digits; the backend applies the same rule. */
export const MIN_DNI_DIGITS = 7;
/** The typed DNI is dropped after this long without a key and the screen goes back to the welcome. */
export const DNI_ENTRY_INACTIVITY_MS = 30_000;
/**
 * After this many unknown DNIs in a row the keypad locks for `DNI_ENTRY_LOCK_MS`. The server enforces the same numbers
 * (backend public-check-limiter.ts); the screen only mirrors them so the message appears at once.
 */
export const DNI_ENTRY_MAX_UNKNOWN = 5;
export const DNI_ENTRY_LOCK_MS = 60_000;
/** Marks a check that comes from the public screen, so the server applies its stricter limits to it. */
export const PUBLIC_SCREEN_SOURCE = 'public-screen' as const;

/** Adds a key to what was typed: only a digit counts, and never more than eight. */
export function appendDigit(value: string, key: string): string {
  return /^\d$/.test(key) ? dniChars(value + key) : value;
}

export function isSubmittableDni(value: string): boolean {
  return /^\d{7,8}$/.test(value);
}

/** The Spanish line for a failed check from the public screen. It never echoes what was typed. */
export function describeDniEntryError(error: unknown): string {
  if (!(error instanceof ApiError)) return KIOSK_TEXT.dniEntry.offline;
  if (error.status === 400) return KIOSK_TEXT.dniEntry.invalid;
  return KIOSK_TEXT.dniEntry.failed;
}
