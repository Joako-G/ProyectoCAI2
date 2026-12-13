import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFirstHeadSecretary, editHiddenInput } from '../../src/modules/users/head-secretary.setup.js';
import { createPgUserRepository } from '../../src/modules/users/pg-user.repository.js';
import { verifyPassword } from '../../src/modules/users/password.js';
import type { DemoUser } from '../../src/modules/users/user.types.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
const users = () => createPgUserRepository(db.pool);
const input = (overrides: Record<string, unknown> = {}) => ({ name: 'Ana Gómez', email: 'ana@club.test', password: 'Club-Password-1', ...overrides });
const account = (overrides: Partial<DemoUser> = {}): DemoUser => ({
  id: 'u1', name: 'Existing', email: 'existing@club.test', passwordHash: 'salt:hash', role: 'secretary', active: true, ...overrides,
});

describe('createFirstHeadSecretary', () => {
  it('creates an active head secretary whose password verifies, and returns no hash', async () => {
    const result = await createFirstHeadSecretary(db.pool, input({ name: '  Ana Gómez ', email: ' Ana@Club.Test ' }));
    expect(result).toMatchObject({ ok: true, user: { name: 'Ana Gómez', email: 'Ana@Club.Test', role: 'head_secretary', active: true } });
    expect(JSON.stringify(result)).not.toMatch(/passwordHash|Club-Password-1/);
    const [stored] = await users().list();
    expect(stored).toMatchObject({ role: 'head_secretary', active: true, email: 'Ana@Club.Test' });
    expect(verifyPassword('Club-Password-1', stored!.passwordHash)).toBe(true);
    expect(stored!.passwordHash).not.toContain('Club-Password-1');
  });

  it('applies the rules of the users screen: name, email and password', async () => {
    for (const [override, failure] of [
      [{ name: 'A' }, 'invalid-name'],
      [{ name: 5 }, 'invalid-name'],
      [{ email: 'not-an-email' }, 'invalid-email'],
      [{ email: undefined }, 'invalid-email'],
      [{ password: 'short' }, 'invalid-password'],
      [{ password: 'x'.repeat(129) }, 'invalid-password'],
    ] as const) {
      expect(await createFirstHeadSecretary(db.pool, input(override)), JSON.stringify(override)).toEqual({ ok: false, failure });
    }
    expect(await users().list()).toEqual([]);
  });

  it('refuses when an active head secretary already exists, and changes nothing', async () => {
    await users().insert(account({ id: 'head', email: 'head@club.test', role: 'head_secretary' }));
    expect(await createFirstHeadSecretary(db.pool, input())).toEqual({ ok: false, failure: 'head-secretary-exists' });
    expect((await users().list()).map(({ id }) => id)).toEqual(['head']);
  });

  it('counts a legacy admin account as a head secretary', async () => {
    await users().insert(account({ id: 'old', email: 'old@club.test', role: 'admin' }));
    expect(await createFirstHeadSecretary(db.pool, input())).toEqual({ ok: false, failure: 'head-secretary-exists' });
  });

  it('is the recovery when accounts exist but none is an active head secretary', async () => {
    await users().insert(account());
    await users().insert(account({ id: 'gone', email: 'gone@club.test', role: 'head_secretary', active: false }));
    const result = await createFirstHeadSecretary(db.pool, input());
    expect(result).toMatchObject({ ok: true, user: { role: 'head_secretary' } });
    expect((await users().list()).map(({ id, role, active }) => `${id}:${role}:${active}`)).toEqual([
      'u1:secretary:true',
      'gone:head_secretary:false',
      expect.stringMatching(/:head_secretary:true$/),
    ]);
  });

  it('refuses an address another account already uses, in any case', async () => {
    await users().insert(account({ email: 'ana@club.test' }));
    expect(await createFirstHeadSecretary(db.pool, input({ email: 'ANA@club.test' }))).toEqual({ ok: false, failure: 'duplicate-email' });
    expect(await users().list()).toHaveLength(1);
  });

  it('creates exactly one head secretary when several run together, and the rest are told one exists', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) => createFirstHeadSecretary(db.pool, input({ name: `Person ${index}`, email: `person${index}@club.test` }))),
    );
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok && result.failure === 'head-secretary-exists')).toHaveLength(7);
    expect((await users().list()).filter(({ role, active }) => role === 'head_secretary' && active)).toHaveLength(1);
  });

  it('also holds when the same person is typed twice at once', async () => {
    const results = await Promise.all(Array.from({ length: 4 }, () => createFirstHeadSecretary(db.pool, input())));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(await users().list()).toHaveLength(1);
  });

  it('shares the users lock: it waits for a transaction that holds it', async () => {
    const holder = await db.pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query("SELECT pg_advisory_xact_lock(hashtext('table:users'))");
      let finished = false;
      const pending = createFirstHeadSecretary(db.pool, input()).then((result) => {
        finished = true;
        return result;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(finished).toBe(false);
      await holder.query('COMMIT');
      expect(await pending).toMatchObject({ ok: true });
    } finally {
      holder.release();
    }
  });
});

describe('editHiddenInput', () => {
  it('collects typed characters without echoing a value back', () => {
    let state = { value: '', done: false, aborted: false };
    for (const key of ['a', 'b', 'ñ', '1']) state = editHiddenInput(state.value, key);
    expect(state).toEqual({ value: 'abñ1', done: false, aborted: false });
  });

  it('removes the last character on backspace, and does nothing on an empty value', () => {
    expect(editHiddenInput('abc', '\u007f').value).toBe('ab');
    expect(editHiddenInput('abc', '\b').value).toBe('ab');
    expect(editHiddenInput('', '\u007f').value).toBe('');
  });

  it('finishes on Enter and aborts on Ctrl-C or Ctrl-D', () => {
    expect(editHiddenInput('abc', '\r')).toEqual({ value: 'abc', done: true, aborted: false });
    expect(editHiddenInput('abc', '\n').done).toBe(true);
    expect(editHiddenInput('abc', '\u0003')).toEqual({ value: '', done: true, aborted: true });
    expect(editHiddenInput('abc', '\u0004').aborted).toBe(true);
  });

  it('ignores other control keys and handles a pasted chunk', () => {
    expect(editHiddenInput('ab', '\u001b[A').value).toBe('ab');
    expect(editHiddenInput('', 'pasted-secret\r')).toEqual({ value: 'pasted-secret', done: true, aborted: false });
  });
});

describe('the create-head-secretary command', () => {
  const run = (env: Record<string, string>, args: string[] = []) =>
    spawnSync(process.execPath, [resolve(__dirname, '../../dist/scripts/create-head-secretary.js'), ...args], {
      // Piped input, no terminal, and no .env: the process reads only what is given here.
      env: { PATH: process.env.PATH ?? '', ...env },
      input: 'Ana Gomez\nana@club.test\nClub-Password-1\nClub-Password-1\n',
      encoding: 'utf8',
      timeout: 20_000,
    });

  it('refuses to run without a terminal, so a password can never come from a pipe, an argument or the environment', () => {
    const result = run({ DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none', PASSWORD: 'Club-Password-1' }, ['Club-Password-1']);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/terminal interactiva/);
    expect(result.stdout + result.stderr).not.toContain('Club-Password-1');
  });

  it('says what is missing when DATABASE_URL is not set', () => {
    const result = run({});
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/DATABASE_URL/);
  });
});
