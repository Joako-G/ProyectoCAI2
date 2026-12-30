import type pg from 'pg';
import type { Queryable } from '../../database/transaction.js';
import type { DeregistrationRepository } from './deregistration.repository.js';
import { DATE_PATTERN } from './deregistration.shape.js';
import type { DebtWaiver, DeregistrationRecord } from './deregistration.types.js';

interface DeregistrationRow {
  memberId: string;
  deregisteredOn: string;
  frozenThrough: string;
  recordedAt: Date;
  closedOn: string | null;
  waiver: DebtWaiver | null;
  keptActive: boolean;
}

// Dates leave the database as text so a club date never passes through a JavaScript Date and its time zone.
const COLUMNS = `member_id AS "memberId", deregistered_on::text AS "deregisteredOn", frozen_through AS "frozenThrough",
  recorded_at AS "recordedAt", closed_on::text AS "closedOn", waiver, kept_active AS "keptActive"`;

const toRecord = ({ waiver, keptActive, ...row }: DeregistrationRow): DeregistrationRecord => ({
  ...row,
  recordedAt: row.recordedAt.toISOString(),
  ...(waiver ? { waiver } : {}),
  ...(keptActive ? { keptActive } : {}),
});

/** Deregistrations live in PostgreSQL (migration 101); the unique index on open records makes `openIfAbsent` atomic. */
export function createPgDeregistrationRepository(pool: pg.Pool): DeregistrationRepository {
  return {
    async list(client: Queryable = pool) {
      const { rows } = await client.query<DeregistrationRow>(`SELECT ${COLUMNS} FROM deregistrations ORDER BY seq`);
      return rows.map(toRecord);
    },
    async openIfAbsent(record) {
      const result = await pool.query(
        `INSERT INTO deregistrations (member_id, deregistered_on, frozen_through, recorded_at, closed_on)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (member_id) WHERE closed_on IS NULL DO NOTHING`,
        [record.memberId, record.deregisteredOn, record.frozenThrough, record.recordedAt, record.closedOn ?? null],
      );
      return result.rowCount === 1;
    },
    async close(memberId, closedOn, client: Queryable = pool) {
      if (!DATE_PATTERN.test(closedOn)) throw new Error(`Invalid closedOn date: ${closedOn}`);
      const result = await client.query('UPDATE deregistrations SET closed_on = $2 WHERE member_id = $1 AND closed_on IS NULL', [memberId, closedOn]);
      return (result.rowCount ?? 0) > 0;
    },
    async discardOpen(memberId) {
      const result = await pool.query('DELETE FROM deregistrations WHERE member_id = $1 AND closed_on IS NULL', [memberId]);
      return (result.rowCount ?? 0) > 0;
    },
    async waive(record, waiver) {
      const result = await pool.query(
        `INSERT INTO deregistrations (member_id, deregistered_on, frozen_through, recorded_at, waiver)
         VALUES ($1, $2, $3, $4, $5::jsonb || '{"openedRecord": true}')
         ON CONFLICT (member_id) WHERE closed_on IS NULL
         DO UPDATE SET waiver = EXCLUDED.waiver || '{"openedRecord": false}' WHERE deregistrations.waiver IS NULL`,
        [record.memberId, record.deregisteredOn, record.frozenThrough, record.recordedAt, JSON.stringify(waiver)],
      );
      return result.rowCount === 1;
    },
    async undoWaiver(memberId) {
      // One statement, so the record is never seen half undone; the two halves cannot match the same row.
      await pool.query(
        `WITH removed AS (
           DELETE FROM deregistrations WHERE member_id = $1 AND closed_on IS NULL AND (waiver->>'openedRecord')::boolean
         )
         UPDATE deregistrations SET waiver = NULL, kept_active = true WHERE member_id = $1 AND closed_on IS NULL AND NOT (waiver->>'openedRecord')::boolean`,
        [memberId],
      );
    },
  };
}
