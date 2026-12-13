import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { lockTable } from '../../database/collection-changes.js';
import { withTransaction } from '../../database/transaction.js';
import { hashPassword } from './password.js';
import { EMAIL_UNIQUE_CONSTRAINT, insertUserRow, toUser, userColumns } from './pg-user.repository.js';
import { hasActiveHeadSecretary, toSafeUser } from './user.service.js';
import type { SafeUser } from './user.types.js';
import { validEmail, validName, validPassword } from './user.validation.js';

export type HeadSecretaryFailure = 'invalid-name' | 'invalid-email' | 'invalid-password' | 'head-secretary-exists' | 'duplicate-email';

export type CreateHeadSecretaryResult = { ok: true; user: SafeUser } | { ok: false; failure: HeadSecretaryFailure };

/**
 * Creates the first head secretary, with the rules of the users screen for the name, the email and the password.
 * "No active head secretary yet" is checked and the account is inserted in one transaction under the users lock that the
 * repository takes for every change of an account, so two runs at once cannot both create one. It also is the recovery
 * when accounts exist but none is an active head secretary. The password is hashed here and never stored, returned or logged.
 */
export async function createFirstHeadSecretary(pool: pg.Pool, input: { name: unknown; email: unknown; password: unknown }): Promise<CreateHeadSecretaryResult> {
  const { name, email, password } = input;
  if (!validName(name)) return { ok: false, failure: 'invalid-name' };
  if (!validEmail(email)) return { ok: false, failure: 'invalid-email' };
  if (!validPassword(password)) return { ok: false, failure: 'invalid-password' };
  // Hashed before the lock is taken, so the table is held only for the two statements that need it.
  const user = { id: randomUUID(), name: name.trim(), email: email.trim(), role: 'head_secretary', passwordHash: hashPassword(password), active: true };
  try {
    return await withTransaction(pool, async (client): Promise<CreateHeadSecretaryResult> => {
      await lockTable(client, 'users');
      const { rows } = await client.query(`SELECT ${userColumns()} FROM users`);
      if (hasActiveHeadSecretary(rows.map(toUser))) return { ok: false, failure: 'head-secretary-exists' };
      const taken = await client.query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [user.email]);
      if (taken.rowCount) return { ok: false, failure: 'duplicate-email' };
      await insertUserRow(client, user);
      return { ok: true, user: toSafeUser(user) };
    });
  } catch (error) {
    // The unique index backs the check up against an account created at this very moment (creations take no lock).
    const { code, constraint } = error as { code?: string; constraint?: string };
    if (code === '23505' && constraint === EMAIL_UNIQUE_CONSTRAINT) return { ok: false, failure: 'duplicate-email' };
    throw error;
  }
}

export interface HiddenInputState {
  value: string;
  done: boolean;
  aborted: boolean;
}

/**
 * Applies what a terminal sends while a secret is typed: characters are added, backspace removes one, Enter finishes and
 * Ctrl-C or Ctrl-D abort. Nothing is echoed, so the secret never reaches the screen. Escape sequences (arrow keys) are ignored.
 */
export function editHiddenInput(current: string, chunk: string): HiddenInputState {
  if (chunk.startsWith('\u001b')) return { value: current, done: false, aborted: false };
  let value = current;
  for (const key of chunk) {
    if (key === '\r' || key === '\n') return { value, done: true, aborted: false };
    if (key === '\u0003' || key === '\u0004') return { value: '', done: true, aborted: true };
    if (key === '\b' || key === '\u007f') value = Array.from(value).slice(0, -1).join('');
    else if (key >= ' ') value += key;
  }
  return { value, done: false, aborted: false };
}
