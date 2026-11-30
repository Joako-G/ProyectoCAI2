import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import type { AuditRecordInput } from '../../src/modules/audit/audit.types.js';
import type { Role } from '../../src/modules/users/user.types.js';
import { createUsersFile, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { createTestContext, validBody } from './helpers.js';

const BASE = '/api/payments/trial-classes';
let baseUrl: string;
let server: Server;
let context: Awaited<ReturnType<typeof createTestContext>>;
let entries: AuditRecordInput[];
const cookies = {} as Record<Role, string>;
const cleanups: Array<() => Promise<void>> = [];

beforeEach(async () => {
  entries = [];
  const users = await createUsersFile();
  context = await createTestContext({ audit: { record: async (entry) => void entries.push(entry) } });
  cleanups.push(users.cleanup, context.cleanup);
  server = await listenOnFetchSafePort(createApp({ storePath: users.storePath, trialClassService: context.service, paymentService: context.payments.service }));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const role of ['head_secretary', 'secretary', 'teacher'] as const) cookies[role] = await signIn(baseUrl, role);
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  while (cleanups.length > 0) await cleanups.pop()!();
});

function send(method: string, path: string, role?: Role, body?: unknown) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(role ? { cookie: cookies[role] } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('trial classes API: authorization', () => {
  it.each([
    ['GET', BASE, undefined],
    ['GET', `${BASE}/missing`, undefined],
    ['POST', BASE, validBody],
    ['POST', `${BASE}/missing/annul`, { reason: 'x' }],
  ])('%s %s answers 401 without a session and 403 to a teacher, writing nothing', async (method, path, body) => {
    expect((await send(method, path, undefined, body)).status).toBe(401);
    expect((await send(method, path, 'teacher', body)).status).toBe(403);
    expect(await context.repository.list()).toEqual([]);
  });

  it('lets the secretary charge but not annul, and the head secretary do both', async () => {
    const created = await send('POST', BASE, 'secretary', validBody);
    expect(created.status).toBe(201);
    const { id } = await created.json();

    const refused = await send('POST', `${BASE}/${id}/annul`, 'secretary', { reason: 'Motivo' });
    expect(refused.status).toBe(403);
    expect((await context.repository.list())[0]!.annulment).toBeUndefined();

    const annulled = await send('POST', `${BASE}/${id}/annul`, 'head_secretary', { reason: 'Motivo' });
    expect(annulled.status).toBe(200);
    expect((await annulled.json()).annulment).toMatchObject({ reason: 'Motivo', by: 'user-head_secretary' });
  });
});

describe('trial classes API', () => {
  it.each(['secretary', 'head_secretary'] as const)('lets the %s charge and read a trial class, with the signed-in user as author', async (role) => {
    const response = await send('POST', BASE, role, { ...validBody, createdBy: 'someone-else', amount: 1 });

    expect(response.status).toBe(201);
    const created = await response.json();
    expect(created).toMatchObject({ dni: '30123456', amount: 3000, createdBy: `user-${role}`, receiptNumber: 1, teacherName: 'Marcos Ledesma' });
    expect(await (await send('GET', `${BASE}/${created.id}`, role)).json()).toEqual(created);
    expect(entries).toEqual([{ actorId: `user-${role}`, action: 'create', entityType: 'trial_class', entityId: created.id }]);
  });

  it('answers a repeated request with the same record and 201, and a different body with 409', async () => {
    const first = await (await send('POST', BASE, 'secretary', validBody)).json();
    const replay = await send('POST', BASE, 'secretary', validBody);
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual(first);

    const conflict = await send('POST', BASE, 'secretary', { ...validBody, method: 'qr' });
    expect(conflict.status).toBe(409);
    expect(await context.repository.list()).toHaveLength(1);
  });

  it('answers 409 over the limit, for an inactive discipline and for one without a price', async () => {
    await send('POST', BASE, 'secretary', { ...validBody, requestId: 'request-0001' });
    await send('POST', BASE, 'secretary', { ...validBody, requestId: 'request-0002' });
    expect((await send('POST', BASE, 'secretary', { ...validBody, requestId: 'request-0003' })).status).toBe(409);

    context.disciplines[0]!.status = 'inactive';
    expect((await send('POST', BASE, 'secretary', { ...validBody, dni: '11222333' })).status).toBe(409);
    context.disciplines[0]!.status = 'active';
    delete context.disciplines[0]!.trialClassPrice;
    expect((await send('POST', BASE, 'secretary', { ...validBody, dni: '11222333' })).status).toBe(409);
  });

  it.each([
    [{ dni: '12' }, 'dni'],
    [{ firstName: ' ' }, 'firstName'],
    [{ method: 'bitcoin' }, 'method'],
    [{ requestId: 'x' }, 'requestId'],
    [{ disciplineId: 'nope' }, 'disciplineId'],
  ])('answers 400 naming the field for %j and stores nothing', async (override, field) => {
    const response = await send('POST', BASE, 'secretary', { ...validBody, ...override });

    expect(response.status).toBe(400);
    expect(JSON.stringify(await response.json())).toContain(field);
    expect(await context.repository.list()).toEqual([]);
  });

  it('answers 400 for a body that is not an object', async () => {
    expect((await send('POST', BASE, 'secretary', [1])).status).toBe(400);
  });

  it('shares the receipt series with member payments over HTTP', async () => {
    const payment = await send('POST', '/api/payments', 'secretary', { memberId: 'member-lucia', concepts: [{ kind: 'socialFee', period: '2026-10' }], method: 'cash', requestId: 'payment-0001' });
    expect((await payment.json()).receiptNumber).toBe(1);
    expect((await (await send('POST', BASE, 'secretary', validBody)).json()).receiptNumber).toBe(2);
  });

  it('lists newest first with the dni and discipline filters, and answers 404 for an unknown id', async () => {
    const a = await (await send('POST', BASE, 'secretary', { ...validBody, requestId: 'request-0001' })).json();
    const b = await (await send('POST', BASE, 'secretary', { ...validBody, dni: '11222333', requestId: 'request-0002' })).json();

    expect((await (await send('GET', BASE, 'secretary')).json()).map((row: { id: string }) => row.id)).toEqual([b.id, a.id]);
    expect((await (await send('GET', `${BASE}?dni=30.123.456`, 'secretary')).json()).map((row: { id: string }) => row.id)).toEqual([a.id]);
    expect(await (await send('GET', `${BASE}?disciplineId=other`, 'secretary')).json()).toEqual([]);
    expect((await send('GET', `${BASE}?dni=12`, 'secretary')).status).toBe(400);
    expect((await send('GET', `${BASE}/missing`, 'secretary')).status).toBe(404);
  });

  it('answers 404 to annul an unknown id, 400 without a reason, and 409 the second time', async () => {
    const { id } = await (await send('POST', BASE, 'secretary', validBody)).json();

    expect((await send('POST', `${BASE}/missing/annul`, 'head_secretary', { reason: 'x' })).status).toBe(404);
    expect((await send('POST', `${BASE}/${id}/annul`, 'head_secretary', {})).status).toBe(400);
    expect((await send('POST', `${BASE}/${id}/annul`, 'head_secretary', { reason: 'Motivo' })).status).toBe(200);
    expect((await send('POST', `${BASE}/${id}/annul`, 'head_secretary', { reason: 'Motivo' })).status).toBe(409);
  });
});
