import type pg from 'pg';
import { createPgSessionStore } from '../../src/modules/auth/pg-session.store.js';
import { createPgUserRepository } from '../../src/modules/users/pg-user.repository.js';
import { hashPassword } from '../../src/modules/users/password.js';
import type { Role } from '../../src/modules/users/user.types.js';
import { sharedPool } from '../helpers/postgres.js';

export const TEST_PASSWORD = 'RolePass123!';

export function emailFor(role: string): string {
  return `${role}@club.test`;
}

/**
 * Makes the accounts of this test file's PostgreSQL schema exactly one active account per given role (new or legacy
 * names, stored as given). The accounts of another role are removed with their sessions; the ones that stay keep theirs,
 * so a second call in the same file does not sign out the first app's users.
 *
 * `app` holds what `createApp` needs to serve these accounts: `createApp({ ...users.app, ... })`.
 * Pass `inPool` to keep the accounts in the schema a suite already migrated, instead of the file's shared one.
 */
export async function createTestUsers(roles: readonly string[] = ['head_secretary', 'secretary', 'teacher'], inPool?: pg.Pool) {
  const pool = inPool ?? (await sharedPool());
  const repository = createPgUserRepository(pool);
  const distinct = [...new Set(roles)];
  const passwordHash = hashPassword(TEST_PASSWORD);
  await pool.query('DELETE FROM users WHERE NOT (id = ANY($1::text[]))', [distinct.map((role) => `user-${role}`)]);
  for (const role of distinct) {
    await pool.query(
      `INSERT INTO users (id, name, email, password_hash, role, active) VALUES ($1, $2, $3, $4, $5, true)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, email = EXCLUDED.email, password_hash = EXCLUDED.password_hash,
         role = EXCLUDED.role, active = true, discipline_ids = '{}'`,
      [`user-${role}`, `Test ${role}`, emailFor(role), passwordHash, role],
    );
  }
  return { pool, repository, app: { userRepository: repository, sessions: createPgSessionStore(pool) }, cleanup: async () => undefined };
}

/** Logs in over HTTP and returns the session cookie header value. */
export async function signIn(baseUrl: string, role: Role = 'head_secretary'): Promise<string> {
  const response = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: emailFor(role), password: TEST_PASSWORD }),
  });
  if (response.status !== 200) throw new Error(`Test login failed for ${role}: ${response.status}`);
  return response.headers.get('set-cookie')!.split(';')[0]!;
}
