import { createJsonStore } from '../../database/json-store.js';
import type { ActivityPause } from './activity-pause.types.js';
import type { ActivityPauseRepository } from './activity-pause.repository.js';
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

const sameMark = (pause: ActivityPause, memberId: string, disciplineId: string, period: string) =>
  pause.memberId === memberId && pause.disciplineId === disciplineId && pause.period === period;

export function createJsonActivityPauseRepository(filePath: string): ActivityPauseRepository {
  const store = createJsonStore<ActivityPause[]>(filePath, []);

  // A parsed-but-wrong shape must never reach a mutation: writing back would destroy the file.
  function assertPauses(value: unknown): ActivityPause[] {
    if (!Array.isArray(value) || !value.every(isWellShaped)) {
      throw new Error(`Invalid activity pauses file ${filePath}: it must contain a JSON array of activity pauses`);
    }
    return value;
  }

  return {
    list: async () => assertPauses(await store.read()),
    async addIfAbsent(pause) {
      let added = false;
      await store.update((current) => {
        const pauses = assertPauses(current);
        added = !pauses.some((entry) => sameMark(entry, pause.memberId, pause.disciplineId, pause.period));
        return added ? [...pauses, pause] : pauses;
      });
      return added;
    },
    async remove(memberId, disciplineId, period) {
      let removed = false;
      await store.update((current) => {
        const pauses = assertPauses(current);
        const kept = pauses.filter((entry) => !sameMark(entry, memberId, disciplineId, period));
        removed = kept.length !== pauses.length;
        return kept;
      });
      return removed;
    },
  };
}
