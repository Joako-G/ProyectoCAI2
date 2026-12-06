import type pg from 'pg';
import { collectionChanges, lockTable } from '../../database/collection-changes.js';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import type { MemberRepository } from './member.repository.js';
import type { Member } from './member.types.js';

interface MemberRow {
  id: string;
  memberNumber: string;
  firstName: string;
  lastName: string;
  dni: string;
  birthDate: string;
  category: Member['category'];
  memberSince: string;
  whatsapp: string;
  disciplineIds: string[];
  email: string | null;
  guardian: Member['guardian'] | null;
  status: Member['status'];
  deactivation: Member['deactivation'] | null;
  disciplinesChangedOn: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// Dates leave the database as text so a club date never passes through a JavaScript Date and its time zone.
const COLUMNS = `id, member_number AS "memberNumber", first_name AS "firstName", last_name AS "lastName", dni,
  birth_date::text AS "birthDate", category, member_since::text AS "memberSince", whatsapp, discipline_ids AS "disciplineIds",
  email, guardian, status, deactivation, disciplines_changed_on::text AS "disciplinesChangedOn",
  created_at AS "createdAt", updated_at AS "updatedAt"`;

// Optional fields that are absent are not part of the member, as they were not part of the JSON record.
function toMember(row: MemberRow): Member {
  const { email, guardian, deactivation, disciplinesChangedOn, createdAt, updatedAt, ...required } = row;
  return {
    ...required,
    ...(email !== null && { email }),
    ...(guardian !== null && { guardian }),
    ...(deactivation !== null && { deactivation }),
    ...(disciplinesChangedOn !== null && { disciplinesChangedOn }),
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

async function readAll(client: Queryable): Promise<Member[]> {
  const { rows } = await client.query<MemberRow>(`SELECT ${COLUMNS} FROM members ORDER BY seq`);
  return rows.map(toMember);
}

async function upsert(client: Queryable, member: Member): Promise<void> {
  await client.query(
    `INSERT INTO members (id, member_number, first_name, last_name, dni, birth_date, category, member_since, whatsapp, discipline_ids,
                          email, guardian, status, deactivation, disciplines_changed_on, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14::jsonb, $15, $16, $17)
     ON CONFLICT (id) DO UPDATE SET
       member_number = EXCLUDED.member_number, first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, dni = EXCLUDED.dni,
       birth_date = EXCLUDED.birth_date, category = EXCLUDED.category, member_since = EXCLUDED.member_since,
       whatsapp = EXCLUDED.whatsapp, discipline_ids = EXCLUDED.discipline_ids, email = EXCLUDED.email, guardian = EXCLUDED.guardian,
       status = EXCLUDED.status, deactivation = EXCLUDED.deactivation, disciplines_changed_on = EXCLUDED.disciplines_changed_on,
       created_at = EXCLUDED.created_at, updated_at = EXCLUDED.updated_at`,
    [
      member.id, member.memberNumber, member.firstName, member.lastName, member.dni, member.birthDate, member.category, member.memberSince,
      member.whatsapp, member.disciplineIds, member.email ?? null, member.guardian ? JSON.stringify(member.guardian) : null, member.status,
      member.deactivation ? JSON.stringify(member.deactivation) : null, member.disciplinesChangedOn ?? null, member.createdAt, member.updatedAt,
    ],
  );
}

/**
 * Members live in PostgreSQL (migration 200). `mutate` keeps the port the service was written against: it reads the
 * rows, runs the change, and writes back only what changed, all in one transaction under a lock on the table. The
 * unique DNI and member number are the backstop of the service's own checks.
 */
export function createPgMemberRepository(pool: pg.Pool): MemberRepository {
  return {
    list: () => readAll(pool),
    mutate: (change) =>
      withTransaction(pool, async (client) => {
        await lockTable(client, 'members');
        const before = await readAll(client);
        const outcome = change(before);
        const { upserts, removedIds } = collectionChanges(before, outcome.members);
        if (removedIds.length > 0) await client.query('DELETE FROM members WHERE id = ANY($1::text[])', [removedIds]);
        for (const member of upserts) await upsert(client, member);
        return outcome.result;
      }),
  };
}
