import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import type { Role } from '../../src/modules/users/user.types.js';
import { createTestUsers, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { createEnrollmentContext, enrollmentBody, medicalBody } from './enrollment.helpers.js';

let baseUrl: string;
let server: Server;
const cookies = {} as Record<Role, string>;

beforeAll(async () => {
  const users = await createTestUsers();
  const context = await createEnrollmentContext();
  server = await listenOnFetchSafePort(createApp({ ...users.app, campEnrollmentService: context.service, campMedicalService: context.medical }));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const role of ['head_secretary', 'secretary', 'teacher'] as const) cookies[role] = await signIn(baseUrl, role);
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function send(method: string, path: string, role?: Role, body?: unknown) {
  const response = await fetch(`${baseUrl}/api/camp${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(role ? { cookie: cookies[role] } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as any };
}

const PURGE = '/season/medical-purge';

describe('camp medical purge API', () => {
  it('needs a session and a camp role', async () => {
    expect((await send('POST', PURGE, undefined, { confirm: true })).status).toBe(401);
    expect((await send('POST', PURGE, 'teacher', { confirm: true })).status).toBe(403);
  });

  it('deletes only with an explicit confirmation, answers the count and refuses the data afterwards', async () => {
    const created = await send('POST', '/enrollments', 'secretary', enrollmentBody());
    const path = `/enrollments/${created.body.id}`;
    await send('PUT', `${path}/medical`, 'secretary', medicalBody());

    for (const body of [undefined, {}, { confirm: 'true' }]) {
      const refused = await send('POST', PURGE, 'secretary', body);
      expect(refused.status).toBe(400);
      expect(Object.keys(refused.body.fieldErrors)).toEqual(['confirm']);
    }
    expect((await send('GET', `${path}/medical`, 'secretary')).status).toBe(200);

    expect(await send('POST', PURGE, 'head_secretary', { confirm: true })).toEqual({ status: 200, body: { count: 1 } });
    expect((await send('GET', `${path}/medical`, 'secretary')).status).toBe(404);
    expect((await send('GET', path, 'secretary')).body.medicalPurgedAt).toBe('2026-12-23T15:00:00.000Z');
    const again = await send('PUT', `${path}/medical`, 'secretary', medicalBody());
    expect(again.status).toBe(409);
    expect(JSON.stringify(again.body)).not.toContain('Penicilina');
    expect((await send('POST', PURGE, 'secretary', { confirm: true })).body).toEqual({ count: 0 });
  });
});
