import { readFile } from 'node:fs/promises';
import { EMAIL_UNIQUE_CONSTRAINT, currentRole, insertUserRow } from '../../modules/users/pg-user.repository.js';
import { assertUsers } from '../../modules/users/user.shape.js';
import type { DemoUser } from '../../modules/users/user.types.js';
import type { StoreImportCounts, StoreImporter } from '../importer.js';
import type { Queryable } from '../transaction.js';

/**
 * Reads `users.json`: `undefined` when the file does not exist, an error that names the file (never quotes its content,
 * which holds password hashes) when it is not valid JSON or has the wrong shape.
 */
export async function readUsersFile(filePath: string): Promise<DemoUser[] | undefined> {
  let raw: string;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Invalid JSON in ${filePath}`);
  }
  return assertUsers(parsed, `file ${filePath}`);
}

/**
 * Inserts the accounts in the order given, skipping an id that is already stored (so it can run again) and mapping the roles
 * from before the role-based authorization. An email that another account already uses fails with the account's id (never
 * its email); the caller's transaction then rolls everything back.
 */
export async function insertUsers(client: Queryable, users: readonly DemoUser[]): Promise<StoreImportCounts> {
  let inserted = 0;
  for (const user of users) {
    try {
      inserted += await insertUserRow(client, { ...user, role: currentRole(user.role) }, { skipExisting: true });
    } catch (error) {
      const { code, constraint } = error as { code?: string; constraint?: string };
      if (code === '23505' && constraint === EMAIL_UNIQUE_CONSTRAINT) {
        throw new Error(`the account ${user.id} uses an email address that another account already has (addresses are compared ignoring case)`);
      }
      throw error;
    }
  }
  return { read: users.length, inserted, skipped: users.length - inserted };
}

/**
 * Imports `users.json` in file order, keeping ids, password hashes, state and the teachers' disciplines. Idempotent: an
 * account whose id is already stored is skipped, never overwritten. The file is never changed or deleted.
 */
export function createUsersImporter(filePath: string): StoreImporter {
  return {
    store: 'users',
    async run({ client }) {
      const users = await readUsersFile(filePath);
      return users === undefined ? { read: 0, inserted: 0, skipped: 0 } : insertUsers(client, users);
    },
  };
}
