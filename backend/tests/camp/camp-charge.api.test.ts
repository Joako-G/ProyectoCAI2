import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import type { Role } from '../../src/modules/users/user.types.js';
import { createTestUsers, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { chargeBody, createChargeContext, enrollmentBody } from './enrollment.helpers.js';

let baseUrl: string;
let server: Server;
let enrollmentId: string;
const cookies = {} as Record<Role, string>;

beforeAll(async () => {
  const users = await createTestUsers();
  const context = await createChargeContext();
  enrollmentId = (await context.service.create(enrollmentBody(), 'user-secretary')).id;
  server = await listenOnFetchSafePort(createApp({ ...users.app, campChargeService: context.charges, campEnrollmentService: context.service, campMedicalService: context.medical }));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const role of ['head_secretary', 'secretary', 'teacher'] as const) cookies[role] = await signIn(baseUrl, role);
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const request = (method: string, path: string, role?: Role, body?: unknown) =>
  fetch(`${baseUrl}/api/camp/charges${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(role ? { cookie: cookies[role] } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe('camp charge API', () => {
  it('needs a session and a camp role on every route', async () => {
    for (const [method, path] of [['GET', ''], ['POST', ''], ['GET', '/x'], ['GET', '/x/receipt.pdf'], ['GET', '/x/whatsapp'], ['POST', '/x/annul']] as const) {
      expect((await request(method, path)).status).toBe(401);
      expect((await request(method, path, 'teacher')).status).toBe(403);
    }
  });

  it('charges, lists, downloads the receipt and lets only the head secretary annul', async () => {
    const created = await request('POST', '', 'secretary', chargeBody(enrollmentId));
    expect(created.status).toBe(201);
    const charge = (await created.json()) as { id: string; createdBy: string };
    expect(charge.createdBy).toBe('user-secretary');

    expect(await (await request('GET', `?enrollmentId=${enrollmentId}`, 'secretary')).json()).toEqual([charge]);
    expect(await (await request('GET', `/${charge.id}`, 'secretary')).json()).toEqual(charge);

    const pdf = await request('GET', `/${charge.id}/receipt.pdf`, 'secretary');
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(pdf.headers.get('content-disposition')).toBe('attachment; filename="comprobante-colonia-0001.pdf"');
    expect(pdf.headers.get('cache-control')).toBe('no-store');

    const delivery = await request('GET', `/${charge.id}/whatsapp`, 'secretary');
    expect(delivery.status).toBe(200);
    expect(await delivery.json()).toEqual({ contacts: [{ relation: 'mother', phone: '3825550001', link: expect.stringMatching(/^https:\/\/wa\.me\/5493825550001\?text=/) }] });

    expect((await request('POST', `/${charge.id}/annul`, 'secretary', { reason: 'Error' })).status).toBe(403);
    expect((await request('POST', `/${charge.id}/annul`, 'head_secretary', {})).status).toBe(400);
    const annulled = await request('POST', `/${charge.id}/annul`, 'head_secretary', { reason: 'Error' });
    expect(annulled.status).toBe(200);
    expect(await annulled.json()).toMatchObject({ annulment: { reason: 'Error', by: 'user-head_secretary' } });
    // An annulled receipt is not sent to the family.
    expect((await request('GET', `/${charge.id}/whatsapp`, 'secretary')).status).toBe(409);
    expect((await request('GET', '/missing', 'secretary')).status).toBe(404);
  });
});
