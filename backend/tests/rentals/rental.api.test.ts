import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import type { AuditRecordInput } from '../../src/modules/audit/audit.types.js';
import type { Role } from '../../src/modules/users/user.types.js';
import { createUsersFile, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { createTestContext } from './helpers.js';

const BASE = '/api/rentals';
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
  server = await listenOnFetchSafePort(createApp({ storePath: users.storePath, rentalService: context.service }));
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

const store = async () => context.repository.read();

describe('rentals API: authorization', () => {
  it.each([
    ['GET', `${BASE}/spaces`, undefined],
    ['GET', `${BASE}/tenants`, undefined],
    ['GET', `${BASE}/agreements`, undefined],
    ['GET', `${BASE}/charges`, undefined],
    ['GET', `${BASE}/charges/missing`, undefined],
    ['POST', `${BASE}/spaces`, { name: 'Salón' }],
    ['POST', `${BASE}/tenants`, { name: 'Buffet' }],
    ['POST', `${BASE}/agreements`, { tenantId: 'a', spaceId: 'b', monthlyAmount: 1 }],
    ['POST', `${BASE}/charges`, { tenantId: 'a', spaceId: 'b' }],
    ['POST', `${BASE}/charges/missing/annul`, { reason: 'x' }],
  ])('%s %s answers 401 without a session and 403 to a teacher, writing nothing', async (method, path, body) => {
    expect((await send(method, path, undefined, body)).status).toBe(401);
    expect((await send(method, path, 'teacher', body)).status).toBe(403);
    expect(await store()).toEqual({ spaces: [], tenants: [], agreements: [], charges: [] });
  });

  it.each([
    ['POST', `${BASE}/spaces`, { name: 'Salón' }],
    ['PUT', `${BASE}/spaces/missing`, { name: 'Salón' }],
    ['POST', `${BASE}/spaces/missing/deactivate`, undefined],
    ['POST', `${BASE}/spaces/missing/reactivate`, undefined],
    ['POST', `${BASE}/tenants`, { name: 'Buffet' }],
    ['PUT', `${BASE}/tenants/missing`, { name: 'Buffet' }],
    ['POST', `${BASE}/tenants/missing/deactivate`, undefined],
    ['POST', `${BASE}/tenants/missing/reactivate`, undefined],
    ['POST', `${BASE}/agreements`, { tenantId: 'a', spaceId: 'b', monthlyAmount: 1 }],
    ['PUT', `${BASE}/agreements/missing`, { monthlyAmount: 1 }],
    ['POST', `${BASE}/agreements/missing/deactivate`, undefined],
    ['POST', `${BASE}/agreements/missing/reactivate`, undefined],
    ['POST', `${BASE}/charges/missing/annul`, { reason: 'x' }],
  ])('%s %s is the head secretary only: 403 to the secretary, writing nothing', async (method, path, body) => {
    const response = await send(method, path, 'secretary', body);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Forbidden' });
    expect(await store()).toEqual({ spaces: [], tenants: [], agreements: [], charges: [] });
    expect(entries).toEqual([]);
  });

  it('lets the secretary read the catalogs and charge, but not manage them or annul', async () => {
    const { space, tenant } = await context.seed();

    for (const path of ['spaces', 'tenants', 'agreements', 'charges']) expect((await send('GET', `${BASE}/${path}`, 'secretary')).status).toBe(200);
    const created = await send('POST', `${BASE}/charges`, 'secretary', { tenantId: tenant.id, spaceId: space.id, period: '2026-10', method: 'cash', requestId: 'request-0001' });
    expect(created.status).toBe(201);
    const { id } = await created.json();
    expect((await send('POST', `${BASE}/charges/${id}/annul`, 'secretary', { reason: 'Motivo' })).status).toBe(403);
    expect((await send('POST', `${BASE}/charges/${id}/annul`, 'head_secretary', { reason: 'Motivo' })).status).toBe(200);
  });
});

describe('rentals API: catalog', () => {
  it('creates, updates, deactivates and reactivates a space as the head secretary', async () => {
    const created = await send('POST', `${BASE}/spaces`, 'head_secretary', { name: 'Salón' });
    expect(created.status).toBe(201);
    const space = await created.json();
    expect(space).toMatchObject({ name: 'Salón', active: true });

    expect(await (await send('PUT', `${BASE}/spaces/${space.id}`, 'head_secretary', { name: 'Salón grande' })).json()).toMatchObject({ name: 'Salón grande' });
    expect(await (await send('POST', `${BASE}/spaces/${space.id}/deactivate`, 'head_secretary')).json()).toMatchObject({ active: false });
    expect(await (await send('POST', `${BASE}/spaces/${space.id}/reactivate`, 'head_secretary')).json()).toMatchObject({ active: true });
    expect(await (await send('GET', `${BASE}/spaces`, 'head_secretary')).json()).toEqual([{ ...space, name: 'Salón grande' }]);
    expect(entries.map((entry) => entry.action)).toEqual(['create', 'update', 'deactivate', 'reactivate']);
  });

  it('answers 400 with the field errors, 409 for a taken name and 404 for an unknown id', async () => {
    const invalid = await send('POST', `${BASE}/spaces`, 'head_secretary', { name: '' });
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).fieldErrors).toEqual({ name: expect.any(String) });
    await send('POST', `${BASE}/spaces`, 'head_secretary', { name: 'Salón' });
    expect((await send('POST', `${BASE}/spaces`, 'head_secretary', { name: 'salon' })).status).toBe(409);
    expect((await send('PUT', `${BASE}/spaces/missing`, 'head_secretary', { name: 'X' })).status).toBe(404);
  });

  it('creates tenants and agreements, and refuses a second active agreement', async () => {
    const space = await (await send('POST', `${BASE}/spaces`, 'head_secretary', { name: 'Salón' })).json();
    const tenant = await (await send('POST', `${BASE}/tenants`, 'head_secretary', { name: 'Buffet', contact: '351', taxId: '20-12345678-9' })).json();
    expect(tenant).toMatchObject({ taxId: '20123456789', contact: '351' });

    const agreement = await send('POST', `${BASE}/agreements`, 'head_secretary', { tenantId: tenant.id, spaceId: space.id, monthlyAmount: 50000 });
    expect(agreement.status).toBe(201);
    expect((await send('POST', `${BASE}/agreements`, 'head_secretary', { tenantId: tenant.id, spaceId: space.id, monthlyAmount: 1 })).status).toBe(409);
  });
});

describe('rentals API: charges', () => {
  it('charges with the agreement amount, answers 201 for a replay and 409 for the same id with another body', async () => {
    const { space, tenant, agreement } = await context.seed();
    const body = { tenantId: tenant.id, spaceId: space.id, period: '2026-10', method: 'cash', requestId: 'request-0001' };

    const first = await send('POST', `${BASE}/charges`, 'secretary', body);
    const replay = await send('POST', `${BASE}/charges`, 'secretary', body);
    const other = await send('POST', `${BASE}/charges`, 'secretary', { ...body, period: '2026-11' });

    expect(first.status).toBe(201);
    const created = await first.json();
    expect(created).toMatchObject({ amount: 50000, agreementId: agreement.id, receiptNumber: 1, createdBy: 'user-secretary' });
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual(created);
    expect(other.status).toBe(409);
  });

  it('takes the user from the session, never from the body', async () => {
    const { space, tenant } = await context.seed();
    const response = await send('POST', `${BASE}/charges`, 'secretary', { tenantId: tenant.id, spaceId: space.id, period: '2026-10', method: 'cash', requestId: 'request-0001', createdBy: 'someone-else', date: '2020-01-01', receiptNumber: 99 });
    expect(await response.json()).toMatchObject({ createdBy: 'user-secretary', date: '2026-10-05', receiptNumber: 1 });
  });

  it('answers 409 for a month already charged and 400 for a missing amount without an agreement', async () => {
    const { space, tenant } = await context.seed();
    const other = await (await send('POST', `${BASE}/spaces`, 'head_secretary', { name: 'Quincho' })).json();
    const body = { tenantId: tenant.id, spaceId: space.id, period: '2026-10', method: 'cash', requestId: 'request-0001' };
    await send('POST', `${BASE}/charges`, 'secretary', body);

    expect((await send('POST', `${BASE}/charges`, 'secretary', { ...body, requestId: 'request-0002' })).status).toBe(409);
    const noAmount = await send('POST', `${BASE}/charges`, 'secretary', { ...body, spaceId: other.id, requestId: 'request-0003' });
    expect(noAmount.status).toBe(400);
    expect((await noAmount.json()).fieldErrors).toEqual({ amount: expect.any(String) });
  });

  it('lists with filters, gets one, annuls with a reason and keeps it listed', async () => {
    const { space, tenant } = await context.seed();
    const body = { tenantId: tenant.id, spaceId: space.id, method: 'transfer', transferReference: 'Op 1' };
    const a = await (await send('POST', `${BASE}/charges`, 'secretary', { ...body, period: '2026-09', requestId: 'request-0001' })).json();
    const b = await (await send('POST', `${BASE}/charges`, 'secretary', { ...body, period: '2026-10', requestId: 'request-0002' })).json();

    expect((await (await send('GET', `${BASE}/charges`, 'secretary')).json()).map((entry: { id: string }) => entry.id)).toEqual([b.id, a.id]);
    expect((await (await send('GET', `${BASE}/charges?period=2026-09&tenantId=${tenant.id}&spaceId=${space.id}`, 'secretary')).json()).map((entry: { id: string }) => entry.id)).toEqual([a.id]);
    expect((await send('GET', `${BASE}/charges?period=bad`, 'secretary')).status).toBe(400);
    expect(await (await send('GET', `${BASE}/charges/${a.id}`, 'secretary')).json()).toEqual(a);
    expect((await send('GET', `${BASE}/charges/missing`, 'secretary')).status).toBe(404);

    expect((await send('POST', `${BASE}/charges/${a.id}/annul`, 'head_secretary', {})).status).toBe(400);
    const annulled = await send('POST', `${BASE}/charges/${a.id}/annul`, 'head_secretary', { reason: 'Cobro duplicado' });
    expect((await annulled.json()).annulment).toMatchObject({ reason: 'Cobro duplicado', by: 'user-head_secretary' });
    expect((await send('POST', `${BASE}/charges/${a.id}/annul`, 'head_secretary', { reason: 'Otra' })).status).toBe(409);
    expect(JSON.stringify(entries)).not.toContain('Cobro duplicado');
  });
});
