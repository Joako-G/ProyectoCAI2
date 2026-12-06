import type pg from 'pg';
import type { ActivityPause } from './activity-pause.types.js';
import type { ActivityPauseRepository } from './activity-pause.repository.js';

interface ActivityPauseRow {
  id: string;
  memberId: string;
  disciplineId: string;
  period: string;
  markedBy: string;
  markedAt: Date;
}

const toPause = (row: ActivityPauseRow): ActivityPause => ({ ...row, markedAt: row.markedAt.toISOString() });

/** Activity pauses live in PostgreSQL (migration 102); the unique constraint on member, discipline and month makes `addIfAbsent` atomic. */
export function createPgActivityPauseRepository(pool: pg.Pool): ActivityPauseRepository {
  return {
    async list() {
      const { rows } = await pool.query<ActivityPauseRow>(
        `SELECT id, member_id AS "memberId", discipline_id AS "disciplineId", period, marked_by AS "markedBy", marked_at AS "markedAt"
           FROM activity_pauses ORDER BY seq`,
      );
      return rows.map(toPause);
    },
    async addIfAbsent(pause) {
      // The conflict target is the mark itself, so a repeated id is an error and never reads as "already marked".
      const result = await pool.query(
        `INSERT INTO activity_pauses (id, member_id, discipline_id, period, marked_by, marked_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (member_id, discipline_id, period) DO NOTHING`,
        [pause.id, pause.memberId, pause.disciplineId, pause.period, pause.markedBy, pause.markedAt],
      );
      return result.rowCount === 1;
    },
    async remove(memberId, disciplineId, period) {
      const result = await pool.query('DELETE FROM activity_pauses WHERE member_id = $1 AND discipline_id = $2 AND period = $3', [memberId, disciplineId, period]);
      return (result.rowCount ?? 0) > 0;
    },
  };
}
