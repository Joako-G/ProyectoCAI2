import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createPgSessionStore, hashToken } from '../../src/modules/auth/pg-session.store.js';
import type { SessionStore } from '../../src/modules/auth/auth.session.js';
import { TEST_PASSWORD, createTestUsers, emailFor } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';

type Users = Awaited<ReturnType<typeof createTestUsers>>;
let users: Users;
const servers: Server[] = [];

async function start(sessions: SessionStore = users.app.sessions) {
  const server = await listenOnFetchSafePort(createApp({ ...users.app, sessions }));
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

beforeAll(async () => {
  users = await createTestUsers(['head_secretary', 'secretary', 'teacher']);
});

// Puts the accounts back as they were (password, active) and ends every session.
beforeEach(async () => {
  await users.pool.query('DELETE FROM sessions');
  users = await createTestUsers(['head_secretary', 'secretary', 'teacher']);
});

afterAll(async () => {
  await Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

const json = { 'content-type': 'application/json' };

async function login(url: string, role = 'head_secretary', password = TEST_PASSWORD): Promise<Response> {
  return fetch(`${url}/auth/login`, { method: 'POST', headers: json, body: JSON.stringify({ email: emailFor(role), password }) });
}
const cookieOf = (response: Response) => response.headers.get('set-cookie')!.split(';')[0]!;
const tokenOf = (cookie: string) => cookie.split('=')[1]!;
const me = (url: string, cookie: string) => fetch(`${url}/auth/me`, { headers: { cookie } });
const sessionRows = async () => (await users.pool.query<{ userId: string; tokenHash: string }>('SELECT user_id AS "userId", token_hash AS "tokenHash" FROM sessions')).rows;

describe('sessions kept in PostgreSQL', () => {
  it('stores the hash of the cookie token, never the token', async () => {
    const url = await start();
    const token = tokenOf(cookieOf(await login(url)));
    expect(await sessionRows()).toEqual([{ userId: 'user-head_secretary', tokenHash: hashToken(token) }]);
  });

  it('keeps a session when the server restarts', async () => {
    const cookie = cookieOf(await login(await start()));
    const restarted = await start(createPgSessionStore(users.pool));
    expect((await me(restarted, cookie)).status).toBe(200);
  });

  it('logout deletes the session row, so the cookie stops working', async () => {
    const url = await start();
    const cookie = cookieOf(await login(url));
    expect((await fetch(`${url}/auth/logout`, { method: 'POST', headers: { cookie } })).status).toBe(204);
    expect(await sessionRows()).toEqual([]);
    expect((await me(url, cookie)).status).toBe(401);
  });

  it('answers 401 for a session unused for more than 12 hours', async () => {
    const url = await start();
    const cookie = cookieOf(await login(url));
    await users.pool.query("UPDATE sessions SET last_seen_at = now() - interval '13 hours'");
    expect((await me(url, cookie)).status).toBe(401);
  });

  it('asks nothing of the database for a request without the cookie', async () => {
    const real = createPgSessionStore(users.pool);
    const resolve = vi.fn(real.resolve);
    const url = await start({ ...real, resolve });
    expect((await fetch(`${url}/auth/me`)).status).toBe(401);
    expect((await fetch(`${url}/health`)).status).toBe(200);
    expect(resolve).not.toHaveBeenCalled();
  });

  it('answers the normal server error, not a signed-in request, when the session cannot be read', async () => {
    const real = createPgSessionStore(users.pool);
    let down = false;
    const url = await start({ ...real, resolve: async (token) => { if (down) throw new Error('connection lost'); return real.resolve(token); } });
    const cookie = cookieOf(await login(url));
    down = true;
    const response = await me(url, cookie);
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain('connection lost');
    down = false;
    expect((await me(url, cookie)).status).toBe(200);
  });
});

describe('ending sessions when an account changes', () => {
  async function userId(role: string): Promise<string> {
    return `user-${role}`;
  }

  it('deactivating an account ends all its sessions', async () => {
    const url = await start();
    const head = cookieOf(await login(url));
    const first = cookieOf(await login(url, 'secretary'));
    const second = cookieOf(await login(url, 'secretary'));
    const response = await fetch(`${url}/users/${await userId('secretary')}`, { method: 'DELETE', headers: { cookie: head } });
    expect(response.status).toBe(200);
    expect((await me(url, first)).status).toBe(401);
    expect((await me(url, second)).status).toBe(401);
    expect((await me(url, head)).status).toBe(200);
    expect((await sessionRows()).map((row) => row.userId)).toEqual(['user-head_secretary']);
  });

  it('a head secretary changing another password ends that user sessions and keeps their own', async () => {
    const url = await start();
    const head = cookieOf(await login(url));
    const teacher = cookieOf(await login(url, 'teacher'));
    const response = await fetch(`${url}/users/${await userId('teacher')}`, { method: 'PATCH', headers: { ...json, cookie: head }, body: JSON.stringify({ password: 'NewPassw0rd!x' }) });
    expect(response.status).toBe(200);
    expect((await me(url, teacher)).status).toBe(401);
    expect((await me(url, head)).status).toBe(200);
    expect((await login(url, 'teacher', 'NewPassw0rd!x')).status).toBe(200);
  });

  it('changing your own password ends your other sessions and keeps the one making the request', async () => {
    const url = await start();
    const here = cookieOf(await login(url));
    const elsewhere = cookieOf(await login(url));
    const other = cookieOf(await login(url, 'secretary'));
    const response = await fetch(`${url}/users/${await userId('head_secretary')}`, { method: 'PATCH', headers: { ...json, cookie: here }, body: JSON.stringify({ password: 'NewPassw0rd!x' }) });
    expect(response.status).toBe(200);
    expect((await me(url, here)).status).toBe(200);
    expect((await me(url, elsewhere)).status).toBe(401);
    expect((await me(url, other)).status).toBe(200);
  });

  it('an edit that does not change the password or the active flag ends nothing', async () => {
    const url = await start();
    const head = cookieOf(await login(url));
    const teacher = cookieOf(await login(url, 'teacher'));
    const response = await fetch(`${url}/users/${await userId('teacher')}`, { method: 'PATCH', headers: { ...json, cookie: head }, body: JSON.stringify({ name: 'Renamed Teacher' }) });
    expect(response.status).toBe(200);
    expect((await me(url, teacher)).status).toBe(200);
  });

  it('a refused change ends nothing', async () => {
    const url = await start();
    const head = cookieOf(await login(url));
    const response = await fetch(`${url}/users/${await userId('head_secretary')}`, { method: 'PATCH', headers: { ...json, cookie: head }, body: JSON.stringify({ active: false }) });
    expect(response.status).toBe(409);
    expect((await me(url, head)).status).toBe(200);
  });

  it('a session of an account deactivated behind the server back is refused at once', async () => {
    const url = await start();
    const cookie = cookieOf(await login(url, 'secretary'));
    await users.pool.query('UPDATE users SET active = false WHERE id = $1', [await userId('secretary')]);
    expect((await me(url, cookie)).status).toBe(401);
  });
});
