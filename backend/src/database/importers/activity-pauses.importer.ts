import { assertActivityPauses } from '../../modules/payments/activity-pause.shape.js';
import type { StoreImporter } from '../importer.js';
import { readJsonFileIfPresent } from './json-file.js';

/**
 * Imports `activity-pauses.json` in file order. Idempotent: a mark is skipped when its id, or its member, discipline
 * and month, is already there.
 */
export function createActivityPausesImporter(filePath: string): StoreImporter {
  return {
    store: 'activity-pauses',
    async run({ client }) {
      const parsed = await readJsonFileIfPresent(filePath);
      if (parsed === undefined) return { read: 0, inserted: 0, skipped: 0 };
      const pauses = assertActivityPauses(parsed, `file ${filePath}`);
      let inserted = 0;
      for (const pause of pauses) {
        const result = await client.query(
          `INSERT INTO activity_pauses (id, member_id, discipline_id, period, marked_by, marked_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT DO NOTHING`,
          [pause.id, pause.memberId, pause.disciplineId, pause.period, pause.markedBy, pause.markedAt],
        );
        inserted += result.rowCount ?? 0;
      }
      return { read: pauses.length, inserted, skipped: pauses.length - inserted };
    },
  };
}
