import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { resolve } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createPgSessionStore } from '../../src/modules/auth/pg-session.store.js';
import { createPgUserRepository } from '../../src/modules/users/pg-user.repository.js';
import { ensureInitialUsers } from '../../src/modules/users/user.bootstrap.js';
import type { SessionStore } from '../../src/modules/auth/auth.session.js';
import type { UserRepository } from '../../src/modules/users/user.repository.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { resetTables, sharedPool } from '../helpers/postgres.js';

// The synthetic demo accounts, created by the first start on an empty users table.
let server: Server;
let baseUrl: string;
let repository: UserRepository;
let pool: Awaited<ReturnType<typeof sharedPool>>;

async function listen(users: UserRepository, sessions: SessionStore = createPgSessionStore(pool)): Promise<{ server: Server; url: string }> {
  const started = await listenOnFetchSafePort(createApp({ userRepository: users, sessions }));
  return { server: started, url: `http://127.0.0.1:${(started.address() as AddressInfo).port}` };
}

beforeAll(async () => {
  pool = await sharedPool();
  await resetTables(pool, 'users');
  await ensureInitialUsers({ pool, filePath: '/nonexistent/users.json' });
  repository = createPgUserRepository(pool);
  ({ server, url: baseUrl } = await listen(repository));
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function signIn(email = 'demo@club.test', password = 'DemoPass123!', url = baseUrl) {
  return fetch(`${url}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
}

const cookieOf = (response: Response) => response.headers.get('set-cookie')!.split(';')[0]!;

describe('POST /auth/login', () => {
  it('authenticates a synthetic active user and returns only safe fields', async () => {
    const response = await signIn();
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.user).toEqual({ id: 'demo-head-secretary', name: 'Demo Head Secretary', email: 'demo@club.test', role: 'head_secretary' });
    expect(payload.capabilities).toContain('users:manage');
    expect(JSON.stringify(payload)).not.toContain('password');
  });

  it('accepts the email in another case', async () => {
    expect((await signIn('DEMO@Club.Test')).status).toBe(200);
  });

  it('rejects invalid credentials without disclosing account state', async () => {
    expect((await signIn('demo@club.test', 'wrong')).status).toBe(401);
  });

  it('answers the same 401 for an unknown account and for an inactive one', async () => {
    const unknown = await signIn('nobody@club.test');
    const inactive = await signIn('inactive@club.test');
    expect(unknown.status).toBe(401);
    expect(inactive.status).toBe(401);
    expect(await inactive.json()).toEqual(await unknown.json());
  });

  it('rejects a body without an email or a password', async () => {
    for (const body of [{}, { email: 'demo@club.test' }, { password: 'DemoPass123!' }, { email: 1, password: 2 }]) {
      const response = await fetch(`${baseUrl}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      expect(response.status).toBe(401);
    }
  });

  it('sets an httpOnly, SameSite=Lax session cookie, and none on a failed login', async () => {
    const cookie = (await signIn()).headers.get('set-cookie');
    expect(cookie).toMatch(/^club_session=[\da-f]{64};/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect((await signIn('demo@club.test', 'wrong')).headers.get('set-cookie')).toBeNull();
  });
});

describe('the session', () => {
  it('/auth/me returns the session user with the cookie and 401 without it', async () => {
    const cookie = cookieOf(await signIn());
    const withCookie = await fetch(`${baseUrl}/auth/me`, { headers: { cookie } });
    expect(withCookie.status).toBe(200);
    const payload = await withCookie.json();
    expect(payload.user).toEqual({ id: 'demo-head-secretary', name: 'Demo Head Secretary', email: 'demo@club.test', role: 'head_secretary' });
    expect(payload.capabilities).toContain('users:manage');
    expect((await fetch(`${baseUrl}/auth/me`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/auth/me`, { headers: { cookie: 'club_session=forged' } })).status).toBe(401);
  });

  it('logout answers 204, clears the cookie and invalidates the session on the server', async () => {
    const cookie = cookieOf(await signIn());
    const logout = await fetch(`${baseUrl}/auth/logout`, { method: 'POST', headers: { cookie } });
    expect(logout.status).toBe(204);
    expect(logout.headers.get('set-cookie')).toMatch(/^club_session=;/);
    // The old token is rejected even if the client keeps sending it.
    expect((await fetch(`${baseUrl}/auth/me`, { headers: { cookie } })).status).toBe(401);
  });

  it('logout without a session is harmless', async () => {
    expect((await fetch(`${baseUrl}/auth/logout`, { method: 'POST' })).status).toBe(204);
  });

  it('a request without the cookie reads no account', async () => {
    const findById = vi.spyOn(repository, 'findById');
    await fetch(`${baseUrl}/auth/me`);
    await fetch(`${baseUrl}/users`);
    expect(findById).not.toHaveBeenCalled();
    findById.mockRestore();
  });

  it('answers the normal server error, and does not treat the request as signed in or out, when the account cannot be read', async () => {
    let down = false;
    const real = createPgSessionStore(pool);
    const flaky: SessionStore = { ...real, resolve: async (token) => { if (down) throw new Error('connection lost'); return real.resolve(token); } };
    const other = await listen(repository, flaky);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const cookie = cookieOf(await signIn('demo@club.test', 'DemoPass123!', other.url));
      down = true;
      const failed = await fetch(`${other.url}/users`, { headers: { cookie } });
      expect(failed.status).toBe(500);
      expect(await failed.json()).toEqual({ error: 'internal_error', message: 'Unexpected error' });
      down = false;
      expect((await fetch(`${other.url}/users`, { headers: { cookie } })).status).toBe(200);
    } finally {
      error.mockRestore();
      await new Promise<void>((resolve) => other.server.close(() => resolve()));
    }
  });
});

describe('authorization on top of the session', () => {
  it('demo accounts log in with the three current roles and /users is limited to the head secretary', async () => {
    for (const [email, role] of [['demo@club.test', 'head_secretary'], ['secretary@club.test', 'secretary'], ['teacher@club.test', 'teacher']] as const) {
      const login = await signIn(email);
      expect(login.status).toBe(200);
      expect((await login.json()).user.role).toBe(role);
      const status = (await fetch(`${baseUrl}/users`, { headers: { cookie: cookieOf(login) } })).status;
      expect(status).toBe(role === 'head_secretary' ? 200 : 403);
    }
  });

  it('login and /auth/me report the capabilities of each role', async () => {
    const expected = {
      'demo@club.test': { includes: ['members:write', 'disciplines:write', 'users:manage'], excludes: [] as string[] },
      'secretary@club.test': { includes: ['members:read', 'members:write', 'disciplines:read'], excludes: ['disciplines:write', 'users:manage'] },
      'teacher@club.test': { includes: ['roster:read'], excludes: ['members:read', 'disciplines:read', 'users:manage'] },
    };
    for (const [email, { includes, excludes }] of Object.entries(expected)) {
      const login = await signIn(email);
      const loginCapabilities = (await login.json()).capabilities as string[];
      const meCapabilities = (await (await fetch(`${baseUrl}/auth/me`, { headers: { cookie: cookieOf(login) } })).json()).capabilities;
      expect(meCapabilities).toEqual(loginCapabilities);
      for (const capability of includes) expect(loginCapabilities, `${email} should have ${capability}`).toContain(capability);
      for (const capability of excludes) expect(loginCapabilities, `${email} should not have ${capability}`).not.toContain(capability);
    }
    expect((await (await signIn('teacher@club.test')).json()).capabilities).toEqual(['roster:read']);
  });

  it('/users requires a session and unwired API routes still answer 404', async () => {
    expect((await fetch(`${baseUrl}/users`)).status).toBe(401);
    const cookie = cookieOf(await signIn());
    expect((await fetch(`${baseUrl}/users`, { headers: { cookie } })).status).toBe(200);
    await fetch(`${baseUrl}/auth/logout`, { method: 'POST', headers: { cookie } });
    expect((await fetch(`${baseUrl}/users`, { headers: { cookie } })).status).toBe(401);
    // No members service is wired in this app, so the route does not exist and answers 404.
    expect((await fetch(`${baseUrl}/api/members`)).status).toBe(404);
  });

  it('CORS allows credentialed requests only from the front-end origin', async () => {
    const allowed = await fetch(`${baseUrl}/auth/me`, { headers: { origin: 'http://localhost:5173' } });
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(allowed.headers.get('access-control-allow-credentials')).toBe('true');
    const other = await fetch(`${baseUrl}/auth/me`, { headers: { origin: 'http://evil.example' } });
    expect(other.headers.get('access-control-allow-origin')).not.toBe('http://evil.example');
  });
});

describe('the synthetic demo accounts', () => {
  it('are stored with hashes and no plaintext passwords', async () => {
    const data = await readFile(resolve(__dirname, '../../src/database/demo-users.json'), 'utf8');
    const users = JSON.parse(data) as Array<Record<string, unknown>>;
    expect(users).toHaveLength(4);
    expect(users.every(({ id, name, email, passwordHash, role, active }) =>
      id && name && String(email).endsWith('.test') && String(passwordHash).includes(':') && role && typeof active === 'boolean')).toBe(true);
    expect(data).not.toContain('DemoPass123!');
    expect(users.every((user) => !Object.hasOwn(user, 'password'))).toBe(true);
  });
});
