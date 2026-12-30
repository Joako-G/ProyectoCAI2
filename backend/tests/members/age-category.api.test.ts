import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createTestUsers, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { createTestContext } from './age-category.helpers.js';
import { BASKET, VOLLEY } from './helpers.js';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

async function startApi(role: 'head_secretary' | 'secretary' = 'head_secretary') {
  const context = await createTestContext();
  cleanups.push(context.cleanup);
  const users = await createTestUsers();
  cleanups.push(users.cleanup);
  const server: Server = await listenOnFetchSafePort(createApp({ ...users.app, memberCategoryService: context.service }));
  cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const cookie = await signIn(baseUrl, role);
  const send = (method: string, path: string, body?: unknown) =>
    fetch(`${baseUrl}${path}`, {
      method,
      headers: { 'content-type': 'application/json', cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { send, ...context };
}

const u13 = { disciplineId: BASKET, name: 'U13', minAge: 12, maxAge: 13, sortOrder: 1 };

describe('member categories API', () => {
  it('answers an empty list before the secretary loads anything', async () => {
    const { send } = await startApi();
    const response = await send('GET', '/api/member-categories');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it('creates a category with 201 and returns it', async () => {
    const { send } = await startApi();
    const response = await send('POST', '/api/member-categories', u13);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ ...u13, status: 'active' });
  });

  it('rejects an invalid range with 400 and names the field', async () => {
    const { send } = await startApi();
    const response = await send('POST', '/api/member-categories', { ...u13, minAge: 13, maxAge: 12 });
    expect(response.status).toBe(400);
    expect(await response.json()).toHaveProperty('fieldErrors.maxAge');
  });

  it('rejects ages another category of the discipline already covers with 400, and accepts them in another one', async () => {
    const { send } = await startApi();
    await send('POST', '/api/member-categories', u13);
    const taken = await send('POST', '/api/member-categories', { ...u13, name: 'U14', minAge: 13, maxAge: 14 });
    expect(taken.status).toBe(400);
    expect(await taken.json()).toHaveProperty('fieldErrors.minAge');
    expect((await send('POST', '/api/member-categories', { ...u13, disciplineId: VOLLEY })).status).toBe(201);
  });

  it('rejects a repeated name with 409', async () => {
    const { send } = await startApi();
    await send('POST', '/api/member-categories', u13);
    expect((await send('POST', '/api/member-categories', { ...u13, minAge: 14, maxAge: 15 })).status).toBe(409);
  });

  it('filters by status so the member form can ask for the active ones', async () => {
    const { send } = await startApi();
    const created = await (await send('POST', '/api/member-categories', u13)).json();
    await send('POST', '/api/member-categories', { disciplineId: BASKET, name: 'U15', minAge: 14, maxAge: 15, sortOrder: 2 });
    await send('POST', `/api/member-categories/${created.id}/deactivate`);
    const active = await (await send('GET', '/api/member-categories?status=active')).json();
    expect(active.map((category: { name: string }) => category.name)).toEqual(['U15']);
  });

  it('answers 404 for an unknown category', async () => {
    const { send } = await startApi();
    expect((await send('GET', '/api/member-categories/missing')).status).toBe(404);
  });

  it('lets a plain secretary read but not write', async () => {
    const { send } = await startApi('secretary');
    expect((await send('GET', '/api/member-categories')).status).toBe(200);
    expect((await send('POST', '/api/member-categories', u13)).status).toBe(403);
  });
});
