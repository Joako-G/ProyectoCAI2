import type pg from 'pg';
import demoUsers from '../../database/demo-users.json';
import { lockTable } from '../../database/collection-changes.js';
import { insertUsers, readUsersFile } from '../../database/importers/users.importer.js';
import { withTransaction } from '../../database/transaction.js';
import type { UserRepository } from './user.repository.js';
import { hasActiveHeadSecretary } from './user.service.js';
import type { DemoUser } from './user.types.js';

export interface InitialUsers {
  /** `existing`: the table already had accounts and nothing was read. `none`: it was empty and no account was created (demo accounts off, no file). */
  source: 'existing' | 'file' | 'demo' | 'none';
  inserted: number;
}

/**
 * First start: when the `users` table is empty, imports `users.json` if the file exists, otherwise creates the demo
 * accounts, so nobody is locked out after the accounts moved to PostgreSQL. The file is never written or deleted.
 * Processes that start together take turns under one lock, so the accounts are imported once.
 * With `demoAccounts: false` (club mode) the demo accounts, whose password is known, are never created.
 */
export async function ensureInitialUsers({ pool, filePath, demoAccounts = true }: { pool: pg.Pool; filePath: string; demoAccounts?: boolean }): Promise<InitialUsers> {
  return withTransaction(pool, async (client): Promise<InitialUsers> => {
    await lockTable(client, 'users');
    const { rows } = await client.query<{ present: boolean }>('SELECT EXISTS (SELECT 1 FROM users) AS present');
    if (rows[0]!.present) return { source: 'existing', inserted: 0 };
    const fromFile = await readUsersFile(filePath);
    if (!fromFile && !demoAccounts) return { source: 'none', inserted: 0 };
    const { inserted } = await insertUsers(client, fromFile ?? (demoUsers as DemoUser[]));
    return { source: fromFile ? 'file' : 'demo', inserted };
  });
}

/** No automatic promotion: an operator must restore a head_secretary account. */
export async function warnWithoutHeadSecretary(
  users: Pick<UserRepository, 'list'>,
  warn: (message: string) => void = console.warn,
  { clubMode = false }: { clubMode?: boolean } = {},
): Promise<void> {
  if (hasActiveHeadSecretary(await users.list())) return;
  if (clubMode) {
    warn('Users store has no active head_secretary: nobody can sign in or manage users. Run `pnpm --filter @club-socios/backend create-head-secretary` to create the first one.');
    return;
  }
  warn('Users store has no active head_secretary: nobody can manage users. Set an account role to "head_secretary" and active to true in the database (or in the users file before the first start), then restart.');
}
