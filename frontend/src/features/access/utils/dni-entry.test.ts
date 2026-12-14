import { describe, expect, it } from 'vitest';
import { ApiError } from '../../members/services/members-api';
import { appendDigit, describeDniEntryError, DNI_ENTRY_INACTIVITY_MS, DNI_ENTRY_LOCK_MS, DNI_ENTRY_MAX_UNKNOWN, isSubmittableDni } from './dni-entry';
import { KIOSK_TEXT } from './kiosk-texts';

describe('masked DNI entry helpers', () => {
  it('uses the documented numbers', () => {
    expect(DNI_ENTRY_INACTIVITY_MS).toBe(30_000);
    expect(DNI_ENTRY_MAX_UNKNOWN).toBe(5);
    expect(DNI_ENTRY_LOCK_MS).toBe(60_000);
  });

  it('takes digits only and never more than eight', () => {
    expect(appendDigit('', '3')).toBe('3');
    expect(appendDigit('301', 'a')).toBe('301');
    expect(appendDigit('301', '.')).toBe('301');
    expect(appendDigit('301', '12')).toBe('301');
    expect(appendDigit('30111222', '9')).toBe('30111222');
  });

  it('accepts seven or eight digits, nothing else', () => {
    expect(isSubmittableDni('3011122')).toBe(true);
    expect(isSubmittableDni('30111222')).toBe(true);
    expect(isSubmittableDni('301112')).toBe(false);
    expect(isSubmittableDni('301112223')).toBe(false);
    expect(isSubmittableDni('3011122a')).toBe(false);
  });

  it('describes a failure in Spanish without the number', () => {
    expect(describeDniEntryError(new TypeError('Failed to fetch'))).toBe(KIOSK_TEXT.dniEntry.offline);
    expect(describeDniEntryError(new ApiError(400, 'validation_error', 'DNI must have 7 or 8 digits'))).toBe(KIOSK_TEXT.dniEntry.invalid);
    expect(describeDniEntryError(new ApiError(500, 'internal_error', 'Unexpected error'))).toBe(KIOSK_TEXT.dniEntry.failed);
  });

  it('counts the digits typed without ever naming them', () => {
    expect(KIOSK_TEXT.dniEntry.digits(0)).toBe('No se escribió ningún dígito');
    expect(KIOSK_TEXT.dniEntry.digits(1)).toBe('Se escribió 1 dígito');
    expect(KIOSK_TEXT.dniEntry.digits(5)).toBe('Se escribieron 5 dígitos');
  });
});
