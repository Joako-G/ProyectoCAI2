import type pg from 'pg';
import { collectionChanges, lockTable } from '../../database/collection-changes.js';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import { ConflictError } from '../../shared/errors.js';
import { foldText } from '../../shared/text.js';
import type { AgeCategoryRepository } from './age-category.repository.js';
import type { AgeCategory } from './age-category.types.js';

interface AgeCategoryRow {
  id: string;
  disciplineId: string | null;
  name: string;
  minAge: number;
  maxAge: number | null;
  sortOrder: number;
  status: AgeCategory['status'];
  createdAt: string | null;
  deactivatedAt: string | null;
}

// `deactivated_at` leaves the database as text so a club date never passes through a JavaScript Date.
const COLUMNS = `id, discipline_id AS "disciplineId", name, min_age AS "minAge", max_age AS "maxAge", sort_order AS "sortOrder", status,
  created_at AS "createdAt", deactivated_at::text AS "deactivatedAt"`;

// An absent `maxAge` is not part of the category, the same way the optional discipline fields are not.
function toCategory({ disciplineId, maxAge, createdAt, deactivatedAt, ...row }: AgeCategoryRow): AgeCategory {
  return {
    ...row,
    ...(disciplineId !== null && { disciplineId }),
    ...(maxAge !== null && { maxAge }),
    ...(createdAt !== null && { createdAt }),
    ...(deactivatedAt !== null && { deactivatedAt }),
  };
}

// Ordered the way the secretary asked for, then by name, so the member form offers them in a stable order.
async function readAll(client: Queryable): Promise<AgeCategory[]> {
  const { rows } = await client.query<AgeCategoryRow>(`SELECT ${COLUMNS} FROM member_categories ORDER BY sort_order, name`);
  return rows.map(toCategory);
}

async function upsert(client: Queryable, category: AgeCategory): Promise<void> {
  await client.query(
    `INSERT INTO member_categories (id, name, name_key, min_age, max_age, sort_order, status, created_at, deactivated_at, discipline_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, name_key = EXCLUDED.name_key, min_age = EXCLUDED.min_age, max_age = EXCLUDED.max_age,
       sort_order = EXCLUDED.sort_order, status = EXCLUDED.status, created_at = EXCLUDED.created_at,
       deactivated_at = EXCLUDED.deactivated_at, discipline_id = EXCLUDED.discipline_id`,
    [
      category.id, category.name, foldText(category.name), category.minAge, category.maxAge ?? null,
      category.sortOrder, category.status, category.createdAt ?? null, category.deactivatedAt ?? null, category.disciplineId ?? null,
    ],
  );
}

/**
 * The member categories live in PostgreSQL (migrations 209 and 217). `mutate` keeps the port the service was written against:
 * it reads the rows, runs the change and writes back only what changed, in one transaction under a lock on the table.
 * The unique folded name is the backstop of the service's own check and answers with the same `ConflictError`.
 */
export function createPgAgeCategoryRepository(pool: pg.Pool): AgeCategoryRepository {
  return {
    list: () => readAll(pool),
    mutate: (change) =>
      withTransaction(pool, async (client) => {
        await lockTable(client, 'member_categories');
        const before = await readAll(client);
        const outcome = change(before);
        const { upserts, removedIds } = collectionChanges(before, outcome.categories);
        try {
          if (removedIds.length > 0) await client.query('DELETE FROM member_categories WHERE id = ANY($1::text[])', [removedIds]);
          for (const category of upserts) await upsert(client, category);
        } catch (error) {
          const { code, constraint } = error as { code?: string; constraint?: string };
          if (code === '23505' && constraint === 'member_categories_discipline_name_unique') {
            throw new ConflictError('A category with this name already exists in the discipline');
          }
          throw error;
        }
        return outcome.result;
      }),
  };
}
