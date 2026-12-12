import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createPgSessionStore } from '../../src/modules/auth/pg-session.store.js';
import { createPgUserRepository } from '../../src/modules/users/pg-user.repository.js';
import { ensureInitialUsers } from '../../src/modules/users/user.bootstrap.js';
import type { UserRepository } from '../../src/modules/users/user.repository.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { resetTables, sharedPool } from '../helpers/postgres.js';

let pool: Awaited<ReturnType<typeof sharedPool>>;
let repository: UserRepository;
let server: Server;
let baseUrl: string;
let sessionCookie: string;

async function listen(users: UserRepository): Promise<{ server: Server; url: string }> {
  const started = await listenOnFetchSafePort(createApp({ userRepository: users, sessions: createPgSessionStore(pool) }));
  return { server: started, url: `http://127.0.0.1:${(started.address() as AddressInfo).port}` };
}

async function signInAt(url: string): Promise<string> {
  const login = await fetch(`${url}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'demo@club.test', password: 'DemoPass123!' }),
  });
  return login.headers.get('set-cookie')!.split(';')[0]!;
}

beforeAll(async () => {
  pool = await sharedPool();
  await resetTables(pool, 'users');
  await ensureInitialUsers({ pool, filePath: '/nonexistent/users.json' });
  repository = createPgUserRepository(pool);
  ({ server, url: baseUrl } = await listen(repository));
  sessionCookie = await signInAt(baseUrl);
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function request(path: string, method = 'GET', body?: unknown, url = baseUrl, cookie = sessionCookie) {
  return fetch(`${url}${path}`, {
    method,
    headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('/users', () => {
  it('lists safe user fields in the order they were added and creates users with a server-generated scrypt hash', async () => {
    const initial = await request('/users');
    expect(initial.status).toBe(200);
    const initialUsers = await initial.json() as Array<Record<string, unknown>>;
    expect(initialUsers.map((user) => user.email)).toEqual(['demo@club.test', 'secretary@club.test', 'teacher@club.test', 'inactive@club.test']);
    // Only teachers carry the extra disciplineIds field.
    for (const user of initialUsers) {
      expect(Object.keys(user).sort().join(',')).toBe(user.role === 'teacher' ? 'active,disciplineIds,email,id,name,role' : 'active,email,id,name,role');
    }

    const created = await request('/users', 'POST', {
      name: 'New Member', email: 'new@club.test', role: 'secretary', password: 'ValidPass123!',
      passwordHash: 'attacker-controlled-hash',
    });
    expect(created.status).toBe(201);
    const user = await created.json() as Record<string, string>;
    expect(Object.keys(user).sort()).toEqual(['active', 'email', 'id', 'name', 'role']);
    expect(user.email).toBe('new@club.test');

    const stored = (await repository.findById(user.id!))!;
    expect(stored.passwordHash).toMatch(/^[\da-f]+:[\da-f]+$/i);
    expect(stored.passwordHash).not.toBe('attacker-controlled-hash');
    expect(JSON.stringify(user)).not.toContain('passwordHash');
    expect((await (await request('/users')).json() as Array<{ id: string }>).at(-1)?.id).toBe(user.id);
  });

  it('rejects invalid fields and case-insensitive duplicate email', async () => {
    for (const body of [
      { name: '', email: 'bad', role: 'owner', password: 'short' },
      { name: 'Valid Name', email: 'not-an-email', role: 'secretary', password: 'ValidPass123!' },
      { name: 'Valid Name', email: 'valid@club.test', role: 'owner', password: 'ValidPass123!' },
      { name: 'Valid Name', email: 'valid@club.test', role: 'admin', password: 'ValidPass123!' },
      { name: 'Valid Name', email: 'valid@club.test', role: 'member', password: 'ValidPass123!' },
      { name: 'Valid Name', email: 'valid@club.test', role: 'secretary', password: 'short' },
    ]) {
      expect((await request('/users', 'POST', body)).status).toBe(400);
    }
    const duplicate = await request('/users', 'POST', { name: 'Duplicate', email: 'DEMO@CLUB.TEST', role: 'secretary', password: 'ValidPass123!' });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toEqual({ error: 'Email already exists' });
  });

  it('answers 409 when an update would take the email of another account in another case', async () => {
    const other = await (await request('/users', 'POST', { name: 'Other One', email: 'other-one@club.test', role: 'secretary', password: 'ValidPass123!' })).json() as { id: string };
    const response = await request(`/users/${other.id}`, 'PATCH', { email: 'Secretary@Club.Test' });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'Email already exists' });
    expect((await repository.findById(other.id))?.email).toBe('other-one@club.test');
  });

  it('updates and logically deactivates users; safe update can reactivate', async () => {
    const created = await request('/users', 'POST', { name: 'Lifecycle User', email: 'lifecycle@club.test', role: 'secretary', password: 'ValidPass123!' });
    const user = await created.json() as { id: string; email: string };
    const updated = await request(`/users/${user.id}`, 'PATCH', { name: 'Updated User', active: false });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toEqual({ ...user, name: 'Updated User', active: false });
    expect((await request('/auth/login', 'POST', { email: user.email, password: 'ValidPass123!' })).status).toBe(401);

    expect((await request(`/users/${user.id}`, 'PATCH', { active: true, passwordHash: 'forged' })).status).toBe(400);
    const reactivated = await request(`/users/${user.id}`, 'PATCH', { active: true });
    expect(reactivated.status).toBe(200);
    expect((await reactivated.json() as { active: boolean }).active).toBe(true);
    expect((await request('/auth/login', 'POST', { email: user.email, password: 'ValidPass123!' })).status).toBe(200);
  });

  it('answers 404 for an unknown user and for an empty or unknown-field update', async () => {
    expect((await request('/users/missing', 'PATCH', { name: 'Some Name' })).status).toBe(404);
    expect((await request('/users/missing', 'DELETE')).status).toBe(404);
    const [first] = await (await request('/users')).json() as Array<{ id: string }>;
    expect((await request(`/users/${first!.id}`, 'PATCH', {})).status).toBe(400);
    expect((await request(`/users/${first!.id}`, 'PATCH', { unknown: 1 })).status).toBe(400);
  });

  it('changes the password, and the new one is the only one that works', async () => {
    const created = await (await request('/users', 'POST', { name: 'Password User', email: 'password@club.test', role: 'secretary', password: 'OldPass123!' })).json() as { id: string };
    expect((await request(`/users/${created.id}`, 'PATCH', { password: 'NewPass123!' })).status).toBe(200);
    expect((await request('/auth/login', 'POST', { email: 'password@club.test', password: 'OldPass123!' })).status).toBe(401);
    expect((await request('/auth/login', 'POST', { email: 'password@club.test', password: 'NewPass123!' })).status).toBe(200);
  });

  it('DELETE deactivates and a newly loaded app reads the same persistent users', async () => {
    const created = await request('/users', 'POST', { name: 'Persistent User', email: 'persistent@club.test', role: 'secretary', password: 'ValidPass123!' });
    const user = await created.json() as { id: string; email: string };
    expect((await request(`/users/${user.id}`, 'DELETE')).status).toBe(200);
    expect((await request('/auth/login', 'POST', { email: user.email, password: 'ValidPass123!' })).status).toBe(401);

    const reloaded = await listen(createPgUserRepository(pool));
    try {
      const response = await fetch(`${reloaded.url}/users`, { headers: { cookie: await signInAt(reloaded.url) } });
      const users = await response.json() as Array<{ id: string; active: boolean }>;
      expect(users.find((candidate) => candidate.id === user.id)?.active).toBe(false);
    } finally {
      await new Promise<void>((resolve) => reloaded.server.close(() => resolve()));
    }
  });

  it('failed storage does not expose a created user or storage details', async () => {
    const failing: UserRepository = {
      ...repository,
      insert: async () => { throw new Error('private storage detail'); },
      update: async () => { throw new Error('private storage detail'); },
    };
    const other = await listen(failing);
    try {
      const cookie = await signInAt(other.url);
      const createResponse = await request('/users', 'POST', { name: 'Failure User', email: 'failure@club.test', role: 'secretary', password: 'ValidPass123!' }, other.url, cookie);
      expect(createResponse.status).toBe(500);
      expect(await createResponse.json()).toEqual({ error: 'Unable to save users' });

      const before = await (await request('/users', 'GET', undefined, other.url, cookie)).json() as Array<{ id: string; role: string }>;
      const existing = before.find((user) => user.role !== 'head_secretary')!;
      const patchResponse = await request(`/users/${existing.id}`, 'PATCH', { name: 'Uncommitted Name' }, other.url, cookie);
      expect(patchResponse.status).toBe(500);
      expect(await patchResponse.json()).toEqual({ error: 'Unable to save users' });
      expect((await request(`/users/${existing.id}`, 'DELETE', undefined, other.url, cookie)).status).toBe(500);

      const after = await (await request('/users', 'GET', undefined, other.url, cookie)).json() as Array<{ id: string; email: string }>;
      expect(after.some((user) => user.email === 'failure@club.test')).toBe(false);
      expect(after.find((user) => user.id === existing.id)).toEqual(before.find((user) => user.id === existing.id));
    } finally {
      await new Promise<void>((resolve) => other.server.close(() => resolve()));
    }
  });

  it('answers 409 when an update or delete would leave no active head secretary', async () => {
    const users = await (await request('/users')).json() as Array<{ id: string; role: string; active: boolean }>;
    const heads = users.filter((user) => user.role === 'head_secretary' && user.active);
    expect(heads).toHaveLength(1);
    const head = heads[0]!;
    for (const attempt of [
      () => request(`/users/${head.id}`, 'PATCH', { role: 'secretary' }),
      () => request(`/users/${head.id}`, 'PATCH', { active: false }),
      () => request(`/users/${head.id}`, 'DELETE'),
    ]) {
      const response = await attempt();
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: 'At least one active head secretary is required' });
    }
    const after = await (await request('/users')).json() as Array<{ id: string }>;
    expect(after.find((user) => user.id === head.id)).toEqual(head);
  });
});
