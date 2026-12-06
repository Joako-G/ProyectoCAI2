import type { DeregistrationRecord } from './deregistration.types.js';
import { PERIOD_PATTERN } from './pricing.js';

export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isWellShaped(value: unknown): value is DeregistrationRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.memberId !== 'string' || record.memberId === '') return false;
  if (typeof record.deregisteredOn !== 'string' || !DATE_PATTERN.test(record.deregisteredOn)) return false;
  if (typeof record.frozenThrough !== 'string' || !PERIOD_PATTERN.test(record.frozenThrough)) return false;
  if (typeof record.recordedAt !== 'string') return false;
  const { closedOn } = record;
  return closedOn === undefined || closedOn === null || (typeof closedOn === 'string' && DATE_PATTERN.test(closedOn));
}

/**
 * Checks what was read from a JSON file before anyone uses or changes it: a parsed-but-wrong shape must never reach a
 * mutation, because writing back would destroy the file. `source` names where it came from, for the message.
 */
export function assertDeregistrationRecords(value: unknown, source: string): DeregistrationRecord[] {
  if (!Array.isArray(value) || !value.every(isWellShaped)) {
    throw new Error(`Invalid deregistrations ${source}: it must contain a JSON array of deregistration records`);
  }
  return value;
}
