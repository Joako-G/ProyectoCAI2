import type { ActivityPause } from './activity-pause.types.js';
import { PERIOD_PATTERN } from './pricing.js';

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function isWellShaped(value: unknown): value is ActivityPause {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const pause = value as Record<string, unknown>;
  return isText(pause.id) && isText(pause.memberId) && isText(pause.disciplineId) && isText(pause.markedBy) && isText(pause.markedAt)
    && typeof pause.period === 'string' && PERIOD_PATTERN.test(pause.period);
}

/**
 * Checks what was read from a JSON file before anyone uses or changes it: a parsed-but-wrong shape must never reach a
 * mutation, because writing back would destroy the file. `source` names where it came from, for the message.
 */
export function assertActivityPauses(value: unknown, source: string): ActivityPause[] {
  if (!Array.isArray(value) || !value.every(isWellShaped)) {
    throw new Error(`Invalid activity pauses ${source}: it must contain a JSON array of activity pauses`);
  }
  return value;
}
