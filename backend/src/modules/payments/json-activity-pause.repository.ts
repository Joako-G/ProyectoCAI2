import { createJsonStore } from '../../database/json-store.js';
import type { ActivityPause } from './activity-pause.types.js';
import type { ActivityPauseRepository } from './activity-pause.repository.js';
import { assertActivityPauses } from './activity-pause.shape.js';

const sameMark = (pause: ActivityPause, memberId: string, disciplineId: string, period: string) =>
  pause.memberId === memberId && pause.disciplineId === disciplineId && pause.period === period;

export function createJsonActivityPauseRepository(filePath: string): ActivityPauseRepository {
  const store = createJsonStore<ActivityPause[]>(filePath, []);

  const assertPauses = (value: unknown) => assertActivityPauses(value, `file ${filePath}`);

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
