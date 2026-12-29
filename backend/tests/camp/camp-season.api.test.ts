import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import type { Role } from '../../src/modules/users/user.types.js';
import { createTestUsers, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { createTestContext, SEASON } from './helpers.js';

let baseUrl: string;
let server: Server;
const cookies = {} as Record<Role, string>;
let context: ReturnType<typeof createTestContext>;

beforeAll(async () => {
  const users = await createTestUsers();
  context = createTestContext();
  server = await listenOnFetchSafePort(createApp({ ...users.app, campSeasonService: context.service }));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const role of ['head_secretary', 'secretary', 'teacher'] as const) cookies[role] = await signIn(baseUrl, role);
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function send(method: string, role?: Role, body?: unknown) {
  return fetch(`${baseUrl}/api/camp/season`, {
    method,
    headers: { 'content-type': 'application/json', ...(role ? { cookie: cookies[role] } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('camp season API', () => {
  it('needs a session and a camp role', async () => {
    expect((await send('GET')).status).toBe(401);
    expect((await send('PUT', undefined, SEASON)).status).toBe(401);
    expect((await send('GET', 'teacher')).status).toBe(403);
    expect((await send('PUT', 'teacher', SEASON)).status).toBe(403);
  });

  it.each(['secretary', 'head_secretary'] as const)('lets the %s save the season and read it back', async (role) => {
    const saved = await send('PUT', role, SEASON);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual(SEASON);
    expect(await (await send('GET', role)).json()).toEqual(SEASON);
    expect(context.recorded.at(-1)).toMatchObject({ actorId: `user-${role}`, entityType: 'camp_season' });
  });

  it('answers 400 with one error per field and keeps the stored season', async () => {
    const before = await (await send('GET', 'secretary')).json();
    const response = await send('PUT', 'secretary', { ...SEASON, endDate: SEASON.startDate, rates: [{ ...SEASON.rates[0], price: 0 }] });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; fieldErrors: Record<string, string> };
    expect(body.error).toBe('validation_error');
    expect(Object.keys(body.fieldErrors).sort()).toEqual(['endDate', 'rates.0.price']);
    expect(await (await send('GET', 'secretary')).json()).toEqual(before);
  });
});
