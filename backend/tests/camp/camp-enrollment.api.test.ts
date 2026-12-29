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
  const response = await fetch(`${baseUrl}/api/camp/enrollments${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(role ? { cookie: cookies[role] } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as any, cache: response.headers.get('cache-control') };
}

describe('camp enrollment API', () => {
  it('needs a session and a camp role on every route', async () => {
    for (const [method, path] of [['GET', ''], ['POST', ''], ['GET', '/x'], ['PUT', '/x'], ['GET', '/x/medical'], ['PUT', '/x/medical']] as const) {
      expect((await send(method, path)).status).toBe(401);
      expect((await send(method, path, 'teacher')).status).toBe(403);
    }
  });

  it('creates, lists, reads and updates an enrollment and keeps its medical record apart', async () => {
    const created = await send('POST', '', 'secretary', enrollmentBody());
    expect(created.status).toBe(201);
    const path = `/${created.body.id}`;

    expect((await send('PUT', `${path}/medical`, 'secretary', medicalBody())).status).toBe(200);
    const medical = await send('GET', `${path}/medical`, 'head_secretary');
    expect(medical.body).toMatchObject({ allergyDetail: 'Penicilina', updatedBy: 'user-secretary' });
    expect(medical.cache).toBe('no-store');

    const listed = await send('GET', '?turno=morning', 'secretary');
    const read = await send('GET', path, 'secretary');
    expect(listed.body).toEqual([read.body]);
    expect(JSON.stringify([listed.body, read.body])).not.toMatch(/Penicilina|bloodType|allergic/);

    const updated = await send('PUT', path, 'head_secretary', enrollmentBody({ turno: 'afternoon' }));
    expect(updated.status).toBe(200);
    expect(updated.body.turno).toBe('afternoon');

    expect((await send('POST', '', 'secretary', enrollmentBody())).status).toBe(409);
  });

  it('answers 400 with field errors and 404 for unknown records', async () => {
    const invalid = await send('PUT', '/missing/medical', 'secretary', medicalBody({ signedBy: '' }));
    expect(invalid.status).toBe(400);
    expect(Object.keys(invalid.body.fieldErrors)).toEqual(['signedBy']);
    expect((await send('GET', '/missing', 'secretary')).status).toBe(404);
    expect((await send('GET', '/missing/medical', 'secretary')).status).toBe(404);
    expect((await send('GET', '?turno=night', 'secretary')).status).toBe(400);
  });
});
