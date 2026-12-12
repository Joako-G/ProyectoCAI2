import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPgSessionStore, hashToken } from '../../src/modules/auth/pg-session.store.js';
import { createPgUserRepository } from '../../src/modules/users/pg-user.repository.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
const store = () => createPgSessionStore(db.pool);
const account = (id: string, overrides: Record<string, unknown> = {}) => ({
  id, name: `User ${id}`, email: `${id}@club.test`, passwordHash: 'salt:hash', role: 'secretary', active: true, ...overrides,
});

beforeEach(async () => {
  const users = createPgUserRepository(db.pool);
  await users.insert(account('u1'));
  await users.insert(account('u2'));
});

const rows = async () => (await db.pool.query<{ tokenHash: string; userId: string }>('SELECT token_hash AS "tokenHash", user_id AS "userId" FROM sessions ORDER BY created_at, token_hash')).rows;
const age = (token: string, seconds: number) =>
  db.pool.query('UPDATE sessions SET last_seen_at = now() - make_interval(secs => $2) WHERE token_hash = $1', [hashToken(token), seconds]);
const lastSeen = async (token: string) => (await db.pool.query<{ at: Date }>('SELECT last_seen_at AS at FROM sessions WHERE token_hash = $1', [hashToken(token)])).rows[0]?.at;

describe('create', () => {
  it('returns a random token and stores only its SHA-256', async () => {
    const token = await store().create('u1');
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(await rows()).toEqual([{ tokenHash: createHash('sha256').update(token).digest('hex'), userId: 'u1' }]);
    expect(JSON.stringify(await rows())).not.toContain(token);
    expect(await store().create('u1')).not.toBe(token);
  });

  it('deletes the sessions unused for longer than the idle time, and keeps the others', async () => {
    const old = await store().create('u1');
    const recent = await store().create('u2');
    await age(old, 12 * 3600 + 60);
    await age(recent, 11 * 3600);
    await store().create('u1');
    const left = (await rows()).map((row) => row.tokenHash);
    expect(left).not.toContain(hashToken(old));
    expect(left).toContain(hashToken(recent));
    expect(left).toHaveLength(2);
  });
});

describe('resolve', () => {
  it('finds the active account of a session and the session id', async () => {
    const token = await store().create('u1');
    expect(await store().resolve(token)).toEqual({
      sessionId: hashToken(token),
      user: { id: 'u1', name: 'User u1', email: 'u1@club.test', role: 'secretary' },
    });
  });

  it('answers null for an unknown or malformed token', async () => {
    expect(await store().resolve('0'.repeat(64))).toBeNull();
    expect(await store().resolve('not a token')).toBeNull();
    expect(await store().resolve('')).toBeNull();
  });

  it('answers null for an inactive account, and for one that was deleted', async () => {
    const token = await store().create('u1');
    await db.pool.query('UPDATE users SET active = false WHERE id = $1', ['u1']);
    expect(await store().resolve(token)).toBeNull();
    const other = await store().create('u2');
    await db.pool.query('DELETE FROM users WHERE id = $1', ['u2']);
    expect(await store().resolve(other)).toBeNull();
    expect(await rows()).toHaveLength(1);
  });

  it('expires a session after 12 hours without use', async () => {
    const token = await store().create('u1');
    await age(token, 12 * 3600 - 60);
    expect(await store().resolve(token)).not.toBeNull();
    await age(token, 12 * 3600 + 60);
    expect(await store().resolve(token)).toBeNull();
  });

  it('moves last_seen_at only after the touch interval', async () => {
    const token = await store().create('u1');
    await age(token, 60);
    const before = await lastSeen(token);
    await store().resolve(token);
    expect(await lastSeen(token)).toEqual(before);
    await age(token, 600);
    const stale = await lastSeen(token);
    await store().resolve(token);
    expect((await lastSeen(token))!.getTime()).toBeGreaterThan(stale!.getTime() + 500_000);
  });

  it('does not extend a session that already expired', async () => {
    const token = await store().create('u1');
    await age(token, 13 * 3600);
    const stale = await lastSeen(token);
    expect(await store().resolve(token)).toBeNull();
    expect(await lastSeen(token)).toEqual(stale);
  });

  it('asks the database exactly once', async () => {
    const token = await store().create('u1');
    const query = vi.fn(db.pool.query.bind(db.pool));
    await createPgSessionStore({ query } as never).resolve(token);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('reads a teacher with the disciplines of the account', async () => {
    await createPgUserRepository(db.pool).insert(account('t1', { role: 'teacher', disciplineIds: ['d1'] }));
    const token = await store().create('t1');
    expect((await store().resolve(token))?.user).toEqual({ id: 't1', name: 'User t1', email: 't1@club.test', role: 'teacher', disciplineIds: ['d1'] });
  });
});

describe('destroy and revokeForUser', () => {
  it('destroy deletes that session only', async () => {
    const first = await store().create('u1');
    const second = await store().create('u1');
    await store().destroy(first);
    expect(await store().resolve(first)).toBeNull();
    expect(await store().resolve(second)).not.toBeNull();
    await expect(store().destroy('unknown')).resolves.toBeUndefined();
  });

  it('revokeForUser deletes every session of the user and none of another', async () => {
    const a = await store().create('u1');
    const b = await store().create('u1');
    const other = await store().create('u2');
    await store().revokeForUser(db.pool, 'u1');
    expect(await store().resolve(a)).toBeNull();
    expect(await store().resolve(b)).toBeNull();
    expect(await store().resolve(other)).not.toBeNull();
  });

  it('revokeForUser can keep one session', async () => {
    const a = await store().create('u1');
    const b = await store().create('u1');
    await store().revokeForUser(db.pool, 'u1', hashToken(a));
    expect(await store().resolve(a)).not.toBeNull();
    expect(await store().resolve(b)).toBeNull();
  });

  it('deleting the account deletes its sessions', async () => {
    await store().create('u1');
    await db.pool.query('DELETE FROM users WHERE id = $1', ['u1']);
    expect(await rows()).toEqual([]);
  });
});
