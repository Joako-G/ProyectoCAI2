import type pg from 'pg';
import { collectionChanges, lockTable } from '../../database/collection-changes.js';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import { ConflictError } from '../../shared/errors.js';
import { foldText } from '../../shared/text.js';
import type { DisciplineRepository } from './discipline.repository.js';
import type { Discipline } from './discipline.types.js';

interface DisciplineRow {
  id: string;
  name: string;
  status: Discipline['status'];
  teachers: string[];
  leadTeacher: string;
  leadTeacherId: string | null;
  trialClassPrice: number | null;
  trialClassLimit: number;
  createdAt: string | null;
  deactivatedAt: string | null;
}

// `deactivated_at` leaves the database as text so a club date never passes through a JavaScript Date. The price is a
// bigint column (pg would return text); a double holds every whole amount up to 2^53 exactly.
const COLUMNS = `id, name, status, teachers, lead_teacher AS "leadTeacher", lead_teacher_id AS "leadTeacherId",
  trial_class_price::float8 AS "trialClassPrice", trial_class_limit AS "trialClassLimit", created_at AS "createdAt",
  deactivated_at::text AS "deactivatedAt"`;

// Optional fields that are absent are not part of the discipline, as they were not part of the JSON record.
function toDiscipline({ leadTeacherId, trialClassPrice, createdAt, deactivatedAt, ...row }: DisciplineRow): Discipline {
  return {
    ...row,
    ...(leadTeacherId !== null && { leadTeacherId }),
    ...(trialClassPrice !== null && { trialClassPrice }),
    ...(createdAt !== null && { createdAt }),
    ...(deactivatedAt !== null && { deactivatedAt }),
  };
}

async function readAll(client: Queryable): Promise<Discipline[]> {
  const { rows } = await client.query<DisciplineRow>(`SELECT ${COLUMNS} FROM disciplines ORDER BY seq`);
  return rows.map(toDiscipline);
}

async function upsert(client: Queryable, discipline: Discipline): Promise<void> {
  await client.query(
    `INSERT INTO disciplines (id, name, name_key, status, teachers, lead_teacher, lead_teacher_id, trial_class_price, trial_class_limit, created_at, deactivated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, name_key = EXCLUDED.name_key, status = EXCLUDED.status, teachers = EXCLUDED.teachers,
       lead_teacher = EXCLUDED.lead_teacher, lead_teacher_id = EXCLUDED.lead_teacher_id, trial_class_price = EXCLUDED.trial_class_price,
       trial_class_limit = EXCLUDED.trial_class_limit, created_at = EXCLUDED.created_at, deactivated_at = EXCLUDED.deactivated_at`,
    [
      discipline.id, discipline.name, foldText(discipline.name), discipline.status, discipline.teachers, discipline.leadTeacher,
      discipline.leadTeacherId ?? null, discipline.trialClassPrice ?? null, discipline.trialClassLimit, discipline.createdAt ?? null,
      discipline.deactivatedAt ?? null,
    ],
  );
}

/**
 * Disciplines live in PostgreSQL (migration 202). `mutate` keeps the port the service was written against: it reads the
 * rows, runs the change and writes back only what changed, in one transaction under a lock on the table. The unique
 * folded name is the backstop of the service's own check, and answers with the same `ConflictError`.
 */
export function createPgDisciplineRepository(pool: pg.Pool): DisciplineRepository {
  return {
    list: () => readAll(pool),
    mutate: (change) =>
      withTransaction(pool, async (client) => {
        await lockTable(client, 'disciplines');
        const before = await readAll(client);
        const outcome = change(before);
        const { upserts, removedIds } = collectionChanges(before, outcome.disciplines);
        try {
          if (removedIds.length > 0) await client.query('DELETE FROM disciplines WHERE id = ANY($1::text[])', [removedIds]);
          for (const discipline of upserts) await upsert(client, discipline);
        } catch (error) {
          const { code, constraint } = error as { code?: string; constraint?: string };
          if (code === '23505' && constraint === 'disciplines_name_key_unique') throw new ConflictError('A discipline with this name already exists');
          throw error;
        }
        return outcome.result;
      }),
  };
}
