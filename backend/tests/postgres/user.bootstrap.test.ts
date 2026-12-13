import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPgUserRepository } from '../../src/modules/users/pg-user.repository.js';
import { ensureInitialUsers, warnWithoutHeadSecretary } from '../../src/modules/users/user.bootstrap.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'users-bootstrap-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const file = () => join(dir, 'users.json');
const users = () => createPgUserRepository(db.pool);
const account = (overrides: Record<string, unknown> = {}) => ({
  id: 'u1', name: 'Ana Gómez', email: 'ana@club.test', passwordHash: 'salt:hash', role: 'head_secretary', active: true, ...overrides,
});

describe('ensureInitialUsers', () => {
  it('imports the users file when the table is empty, and never changes the file', async () => {
    const content = JSON.stringify([account(), account({ id: 'u2', email: 'u2@club.test', role: 'admin' })]);
    await writeFile(file(), content);
    expect(await ensureInitialUsers({ pool: db.pool, filePath: file() })).toEqual({ source: 'file', inserted: 2 });
    expect((await users().list()).map(({ id, role }) => `${id}:${role}`)).toEqual(['u1:head_secretary', 'u2:head_secretary']);
    expect(await readFile(file(), 'utf8')).toBe(content);
  });

  it('creates the demo accounts when there is no file, and writes no file', async () => {
    expect(await ensureInitialUsers({ pool: db.pool, filePath: file() })).toEqual({ source: 'demo', inserted: 4 });
    const stored = await users().list();
    expect(stored.map(({ email }) => email)).toEqual(['demo@club.test', 'secretary@club.test', 'teacher@club.test', 'inactive@club.test']);
    await expect(readFile(file())).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('does nothing when the table already has accounts, even with a file present', async () => {
    await users().insert({ ...account(), id: 'existing', email: 'existing@club.test' });
    await writeFile(file(), JSON.stringify([account()]));
    expect(await ensureInitialUsers({ pool: db.pool, filePath: file() })).toEqual({ source: 'existing', inserted: 0 });
    expect((await users().list()).map(({ id }) => id)).toEqual(['existing']);
  });

  it('does not read the file once there are accounts', async () => {
    await users().insert({ ...account(), id: 'existing', email: 'existing@club.test' });
    await writeFile(file(), '{not json');
    await expect(ensureInitialUsers({ pool: db.pool, filePath: file() })).resolves.toEqual({ source: 'existing', inserted: 0 });
  });

  it('stops with a clear message and writes nothing when the file is not valid', async () => {
    await writeFile(file(), '{not json');
    await expect(ensureInitialUsers({ pool: db.pool, filePath: file() })).rejects.toThrow(/Invalid JSON/);
    expect(await users().list()).toEqual([]);
  });

  it('is safe when several processes start together: the accounts are imported once', async () => {
    await writeFile(file(), JSON.stringify([account(), account({ id: 'u2', email: 'u2@club.test' })]));
    const results = await Promise.all(Array.from({ length: 6 }, () => ensureInitialUsers({ pool: db.pool, filePath: file() })));
    expect(results.filter(({ source }) => source === 'file')).toHaveLength(1);
    expect(results.filter(({ source }) => source === 'existing')).toHaveLength(5);
    expect(await users().list()).toHaveLength(2);
  });
});

describe('ensureInitialUsers in club mode (no demo accounts)', () => {
  it('creates no account when there is no file: nobody gets a known password', async () => {
    expect(await ensureInitialUsers({ pool: db.pool, filePath: file(), demoAccounts: false })).toEqual({ source: 'none', inserted: 0 });
    expect(await users().list()).toEqual([]);
  });

  it('still imports an existing users file', async () => {
    await writeFile(file(), JSON.stringify([account()]));
    expect(await ensureInitialUsers({ pool: db.pool, filePath: file(), demoAccounts: false })).toEqual({ source: 'file', inserted: 1 });
    expect((await users().list()).map(({ id }) => id)).toEqual(['u1']);
  });

  it('leaves existing accounts alone', async () => {
    await users().insert({ ...account(), id: 'existing', email: 'existing@club.test' });
    expect(await ensureInitialUsers({ pool: db.pool, filePath: file(), demoAccounts: false })).toEqual({ source: 'existing', inserted: 0 });
  });
});

describe('warnWithoutHeadSecretary', () => {
  it('in club mode names the command that creates the first head secretary', async () => {
    const warn = vi.fn();
    await warnWithoutHeadSecretary(users(), warn, { clubMode: true });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('create-head-secretary'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no active head_secretary'));
  });

  it('warns clearly, changes no accounts and promotes nobody', async () => {
    await users().insert({ ...account(), role: 'secretary' });
    const warn = vi.fn();
    await warnWithoutHeadSecretary(users(), warn);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no active head_secretary'));
    expect((await users().list())[0]?.role).toBe('secretary');
  });

  it('stays silent when an active head secretary exists', async () => {
    await users().insert(account());
    const warn = vi.fn();
    await warnWithoutHeadSecretary(users(), warn);
    expect(warn).not.toHaveBeenCalled();
  });
});
