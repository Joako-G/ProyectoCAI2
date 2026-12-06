import type pg from 'pg';
import { collectionChanges, lockTable } from '../../database/collection-changes.js';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import type { MembershipRepository } from './membership.repository.js';
import type { Membership } from './membership.types.js';

interface MembershipRow {
  id: string;
  memberId: string;
  disciplineId: string;
  startDate: string;
  status: Membership['status'];
  endDate: string | null;
  endReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// Dates leave the database as text so a club date never passes through a JavaScript Date and its time zone.
const COLUMNS = `id, member_id AS "memberId", discipline_id AS "disciplineId", start_date::text AS "startDate", status,
  end_date::text AS "endDate", end_reason AS "endReason", created_at AS "createdAt", updated_at AS "updatedAt"`;

function toMembership({ endDate, endReason, createdAt, updatedAt, ...row }: MembershipRow): Membership {
  return {
    ...row,
    ...(endDate !== null && { endDate }),
    ...(endReason !== null && { endReason }),
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

async function readAll(client: Queryable): Promise<Membership[]> {
  const { rows } = await client.query<MembershipRow>(`SELECT ${COLUMNS} FROM memberships ORDER BY seq`);
  return rows.map(toMembership);
}

async function upsert(client: Queryable, membership: Membership): Promise<void> {
  await client.query(
    `INSERT INTO memberships (id, member_id, discipline_id, start_date, status, end_date, end_reason, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (id) DO UPDATE SET
       member_id = EXCLUDED.member_id, discipline_id = EXCLUDED.discipline_id, start_date = EXCLUDED.start_date, status = EXCLUDED.status,
       end_date = EXCLUDED.end_date, end_reason = EXCLUDED.end_reason, created_at = EXCLUDED.created_at, updated_at = EXCLUDED.updated_at`,
    [
      membership.id, membership.memberId, membership.disciplineId, membership.startDate, membership.status,
      membership.endDate ?? null, membership.endReason ?? null, membership.createdAt, membership.updatedAt,
    ],
  );
}

/**
 * Memberships live in PostgreSQL (migration 201). `mutate` keeps the port the service was written against: it reads the
 * rows, runs the change and writes back only what changed, in one transaction under a lock on the table, so two syncs
 * never open the same membership twice.
 */
export function createPgMembershipRepository(pool: pg.Pool): MembershipRepository {
  return {
    list: () => readAll(pool),
    mutate: (change) =>
      withTransaction(pool, async (client) => {
        await lockTable(client, 'memberships');
        const before = await readAll(client);
        const outcome = change(before);
        const { upserts, removedIds } = collectionChanges(before, outcome.memberships);
        if (removedIds.length > 0) await client.query('DELETE FROM memberships WHERE id = ANY($1::text[])', [removedIds]);
        for (const membership of upserts) await upsert(client, membership);
        return outcome.result;
      }),
  };
}
