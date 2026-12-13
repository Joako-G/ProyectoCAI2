import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/database/importer.js';
import { createUsersImporter } from '../../src/database/importers/users.importer.js';
import { createPgUserRepository } from '../../src/modules/users/pg-user.repository.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'users-import-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const file = () => join(dir, 'users.json');
const write = (value: unknown) => writeFile(file(), JSON.stringify(value));
const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [createUsersImporter(file())], options);
const stored = () => createPgUserRepository(db.pool).list();

const account = (overrides: Record<string, unknown> = {}) => ({
  id: 'u1', name: 'Ana Gómez', email: 'ana@club.test', passwordHash: 'salt:hash', role: 'secretary', active: true, ...overrides,
});

describe('users importer', () => {
  it('has nothing to import when no file exists', async () => {
    expect(await run()).toEqual([{ store: 'users', read: 0, inserted: 0, skipped: 0 }]);
  });

  it('imports in file order, keeping ids, hashes, state and the teachers disciplines', async () => {
    const first = account({ id: 'b', email: 'b@club.test', role: 'teacher', disciplineIds: ['d1', 'd2'] });
    const second = account({ id: 'a', email: 'a@club.test', active: false });
    await write([first, second]);
    expect(await run()).toEqual([{ store: 'users', read: 2, inserted: 2, skipped: 0 }]);
    expect(await stored()).toEqual([first, second]);
  });

  it('maps the roles from before the role-based authorization', async () => {
    await write([account({ id: 'a', email: 'a@club.test', role: 'admin' }), account({ id: 'm', email: 'm@club.test', role: 'member' })]);
    await run();
    expect((await stored()).map(({ role }) => role)).toEqual(['head_secretary', 'secretary']);
  });

  it('is idempotent: a second run inserts nothing and never overwrites an account', async () => {
    await write([account(), account({ id: 'u2', email: 'u2@club.test' })]);
    await run();
    await db.pool.query("UPDATE users SET name = 'Changed in the database' WHERE id = 'u1'");
    expect(await run()).toEqual([{ store: 'users', read: 2, inserted: 0, skipped: 2 }]);
    expect((await stored())[0]?.name).toBe('Changed in the database');
  });

  it('writes nothing on a dry run', async () => {
    await write([account()]);
    expect(await run({ dryRun: true })).toEqual([{ store: 'users', read: 1, inserted: 1, skipped: 0 }]);
    expect(await stored()).toEqual([]);
  });

  it('refuses two accounts that share an email in any case, naming the account and not the email', async () => {
    await write([account(), account({ id: 'u2', email: 'ANA@club.test' })]);
    const failure = await run().catch((error: Error) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toMatch(/users/);
    expect((failure as Error).message).toMatch(/u2/);
    expect((failure as Error).message).not.toMatch(/ana@/i);
    expect(await stored()).toEqual([]);
  });

  it('refuses an email already stored under another id, writing nothing', async () => {
    await write([account()]);
    await run();
    await write([account({ id: 'u3', email: 'u3@club.test' }), account({ id: 'other', email: 'Ana@Club.Test' })]);
    await expect(run()).rejects.toThrow(/users/);
    expect((await stored()).map(({ id }) => id)).toEqual(['u1']);
  });

  it.each([
    ['not an array', { id: 'u1' }],
    ['an account without a hash', [{ ...account(), passwordHash: undefined }]],
    ['an account whose active flag is not a boolean', [account({ active: 'yes' })]],
    ['an account whose disciplines are not a list of text', [account({ disciplineIds: [1] })]],
    ['an account with an empty id', [account({ id: '' })]],
    ['two accounts with the same id', [account(), account({ email: 'other@club.test' })]],
  ])('refuses a file with %s, writing nothing', async (_name, value) => {
    await write(value);
    await expect(run()).rejects.toThrow(/users/);
    expect(await stored()).toEqual([]);
  });
});
