import { assertStandings } from '../../modules/standings/standing.shape.js';
import type { StoreImporter } from '../importer.js';
import { readJsonFileIfPresent } from './json-file.js';

/**
 * Imports `standings.json`: the stored standings are derived and the next run would rebuild them, but the history of
 * changes cannot be regenerated from the payments, so it is kept entry by entry and in file order. A missing file has
 * nothing to import (the first run starts the history). Idempotent: a member already stored is left as it is (the
 * database may hold a newer run), a history entry identical to one already stored is skipped, and the last run's
 * instant never moves back. `read`/`inserted` count members plus history entries.
 */
export function createStandingsImporter(filePath: string): StoreImporter {
  return {
    store: 'standings',
    async run({ client }) {
      const parsed = await readJsonFileIfPresent(filePath);
      if (parsed === undefined) return { read: 0, inserted: 0, skipped: 0 };
      const data = assertStandings(parsed, `file ${filePath}`);
      let inserted = 0;
      for (const [memberId, entry] of Object.entries(data.members)) {
        const result = await client.query(
          `INSERT INTO member_standings (member_id, standing, since, due_months, last_payment_on)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (member_id) DO NOTHING`,
          [memberId, entry.standing, entry.since, entry.dueMonths, entry.lastPaymentOn],
        );
        inserted += result.rowCount ?? 0;
      }
      // There is no natural key for a change, so an entry is skipped when an identical one is already stored.
      for (const change of data.history) {
        const result = await client.query(
          `INSERT INTO standing_history (member_id, from_standing, to_standing, changed_on, recorded_at)
           SELECT $1::text, $2::text, $3::text, $4::date, $5::timestamptz
            WHERE NOT EXISTS (
              SELECT 1 FROM standing_history
               WHERE member_id = $1 AND from_standing IS NOT DISTINCT FROM $2::text AND to_standing = $3
                 AND changed_on = $4::date AND recorded_at = $5::timestamptz
            )`,
          [change.memberId, change.from, change.to, change.on, change.recordedAt],
        );
        inserted += result.rowCount ?? 0;
      }
      if (data.evaluatedAt !== null) {
        await client.query(
          `INSERT INTO standing_run (evaluated_at) VALUES ($1)
           ON CONFLICT (id) DO UPDATE SET evaluated_at = GREATEST(standing_run.evaluated_at, EXCLUDED.evaluated_at)`,
          [data.evaluatedAt],
        );
      }
      const read = Object.keys(data.members).length + data.history.length;
      return { read, inserted, skipped: read - inserted };
    },
  };
}
