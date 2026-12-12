import type pg from 'pg';
import { lockTable } from '../../database/collection-changes.js';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import type { UserRepository, UserUpdateResult } from './user.repository.js';
import { legacyRoles, type DemoUser } from './user.types.js';

interface UserRow {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: string;
  active: boolean;
  disciplineIds: string[];
}

export const EMAIL_UNIQUE_CONSTRAINT = 'users_email_lower_unique';

/** The columns of `users`, named as `UserRow`; `alias` is the table alias of a query that joins it. */
export function userColumns(alias = 'users'): string {
  return `${alias}.id, ${alias}.name, ${alias}.email, ${alias}.password_hash AS "passwordHash", ${alias}.role, ${alias}.active, ${alias}.discipline_ids AS "disciplineIds"`;
}

/** The stored role under its current name. A role that is not a legacy one is returned as stored, never through the object prototype. */
export function currentRole(role: string): string {
  return Object.hasOwn(legacyRoles, role) ? legacyRoles[role]! : role;
}

/** Only teachers carry disciplines; a teacher without any has an empty list. */
export function toUser(row: UserRow): DemoUser {
  const role = currentRole(row.role);
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.passwordHash,
    role,
    active: row.active,
    ...(role === 'teacher' ? { disciplineIds: row.disciplineIds } : {}),
  };
}

function isEmailConflict(error: unknown): boolean {
  const { code, constraint } = error as { code?: string; constraint?: string };
  return code === '23505' && constraint === EMAIL_UNIQUE_CONSTRAINT;
}

/** Inserts one account; with `skipExisting` an account whose id is already stored is left alone. Returns the rows inserted. */
export async function insertUserRow(client: Queryable, user: DemoUser, { skipExisting = false } = {}): Promise<number> {
  const result = await client.query(
    `INSERT INTO users (id, name, email, password_hash, role, active, discipline_ids)
     VALUES ($1, $2, $3, $4, $5, $6, $7)${skipExisting ? ' ON CONFLICT (id) DO NOTHING' : ''}`,
    [user.id, user.name, user.email, user.passwordHash, user.role, user.active, user.disciplineIds ?? []],
  );
  return result.rowCount ?? 0;
}

async function readAll(client: Queryable): Promise<DemoUser[]> {
  const { rows } = await client.query<UserRow>(`SELECT ${userColumns()} FROM users ORDER BY seq`);
  return rows.map(toUser);
}

// Stored roles that read as head_secretary: its own name and the legacy names that map to it.
const HEAD_ROLES = ['head_secretary', ...Object.keys(legacyRoles).filter((role) => legacyRoles[role] === 'head_secretary')];

async function countActiveHeads(client: Queryable): Promise<number> {
  const { rows } = await client.query<{ heads: number }>('SELECT count(*)::int AS heads FROM users WHERE active AND role = ANY($1::text[])', [HEAD_ROLES]);
  return rows[0]!.heads;
}

// Rolls the transaction back and carries the answer out of it.
class Refused extends Error {
  constructor(readonly result: Extract<UserUpdateResult, { ok: false }>) {
    super(result.failure);
  }
}

/**
 * User accounts live in PostgreSQL (migration 108). The email is unique ignoring case through an index, which is also
 * what two simultaneous creations race on. Every change of an existing account takes one lock for the whole table, so the
 * "at least one active head secretary" rule is checked against the accounts as they are when the change is stored.
 */
export function createPgUserRepository(pool: pg.Pool): UserRepository {
  return {
    list: () => readAll(pool),

    async findById(id) {
      const { rows } = await pool.query<UserRow>(`SELECT ${userColumns()} FROM users WHERE id = $1`, [id]);
      return rows[0] ? toUser(rows[0]) : undefined;
    },

    async findByEmail(email) {
      const { rows } = await pool.query<UserRow>(`SELECT ${userColumns()} FROM users WHERE lower(email) = lower($1)`, [email]);
      return rows[0] ? toUser(rows[0]) : undefined;
    },

    async insert(user) {
      try {
        await insertUserRow(pool, user);
        return { ok: true };
      } catch (error) {
        if (isEmailConflict(error)) return { ok: false, failure: 'duplicate-email' };
        throw error;
      }
    },

    async update(id, change, hooks) {
      try {
        return await withTransaction(pool, async (client): Promise<UserUpdateResult> => {
          await lockTable(client, 'users');
          const { rows } = await client.query<UserRow>(`SELECT ${userColumns()} FROM users WHERE id = $1`, [id]);
          if (!rows[0]) return { ok: false, failure: 'not-found' };
          const previous = toUser(rows[0]);
          const outcome = change(previous);
          if (!outcome.ok) return { ok: false, failure: outcome.failure };
          const user = outcome.user;

          // The address is checked before the head secretary rule, as the service always did; the unique index backs it up
          // against an account created at this very moment (creations do not take the table lock).
          const taken = await client.query('SELECT 1 FROM users WHERE id <> $1 AND lower(email) = lower($2)', [id, user.email]);
          if (taken.rowCount) throw new Refused({ ok: false, failure: 'duplicate-email' });
          const heads = await countActiveHeads(client);
          const isHead = (candidate: DemoUser) => candidate.active && currentRole(candidate.role) === 'head_secretary';
          const after = heads - (isHead(previous) ? 1 : 0) + (isHead(user) ? 1 : 0);
          if (heads > 0 && after === 0) throw new Refused({ ok: false, failure: 'last-head-secretary' });

          await client.query(
            'UPDATE users SET name = $2, email = $3, password_hash = $4, role = $5, active = $6, discipline_ids = $7 WHERE id = $1',
            [id, user.name, user.email, user.passwordHash, user.role, user.active, user.disciplineIds ?? []],
          );
          await hooks?.afterUpdate?.(client, { previous, user });
          return { ok: true, previous, user };
        });
      } catch (error) {
        if (error instanceof Refused) return error.result;
        if (isEmailConflict(error)) return { ok: false, failure: 'duplicate-email' };
        throw error;
      }
    },

    setDisciplineTeachers: (disciplineId, teacherIds) =>
      withTransaction(pool, async (client) => {
        await lockTable(client, 'users');
        const { rows } = await client.query<UserRow>(`SELECT ${userColumns()} FROM users WHERE role = 'teacher' ORDER BY seq FOR UPDATE`);
        for (const row of rows) {
          const has = row.disciplineIds.includes(disciplineId);
          const wanted = teacherIds.includes(row.id);
          if (has === wanted) continue;
          const others = row.disciplineIds.filter((existing) => existing !== disciplineId);
          await client.query('UPDATE users SET discipline_ids = $2 WHERE id = $1', [row.id, wanted ? [...others, disciplineId] : others]);
        }
      }),
  };
}
