import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import type { Role } from '../../src/modules/users/user.types.js';
import { createTestUsers, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { MEMBER_ID, createTestContext, membership } from './payment.helpers.js';

let baseUrl: string;
let server: Server;
const cookies = {} as Record<Role, string>;
const cleanups: Array<() => Promise<void>> = [];

// Today is 2026-10-05. The member is in basket since September and in volley since October.
beforeEach(async () => {
  const users = await createTestUsers();
  const context = await createTestContext({ memberships: [membership('basket', '2026-09-01'), membership('volley', '2026-10-01')] });
  cleanups.push(users.cleanup, context.cleanup);
  server = await listenOnFetchSafePort(createApp({ ...users.app, paymentService: context.service }));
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

const pauses = `/api/payments/members/${MEMBER_ID}/activity-pauses`;
const accountPath = `/api/payments/members/${MEMBER_ID}/account`;

describe('activity pauses API: authorization', () => {
  it('answers 401 without a session and 403 to a teacher, on the mark and on the undo', async () => {
    for (const [method, path, body] of [['POST', pauses, { disciplineId: 'basket' }], ['DELETE', `${pauses}/basket`, undefined]] as const) {
      expect((await send(method, path, undefined, body)).status).toBe(401);
      expect((await send(method, path, 'teacher', body)).status).toBe(403);
    }
  });

  it('lets a secretary and the head secretary mark and undo', async () => {
    expect((await send('POST', pauses, 'secretary', { disciplineId: 'basket' })).status).toBe(201);
    expect((await send('DELETE', `${pauses}/basket`, 'head_secretary')).status).toBe(204);
    expect((await send('POST', pauses, 'head_secretary', { disciplineId: 'basket' })).status).toBe(201);
    expect((await send('DELETE', `${pauses}/basket`, 'secretary')).status).toBe(204);
  });
});

describe('activity pauses API: mark and undo', () => {
  it('marks the current month, shows it in the account and takes the fee off the owed list', async () => {
    const response = await send('POST', pauses, 'secretary', { disciplineId: 'basket' });
    expect(await response.json()).toMatchObject({ memberId: MEMBER_ID, disciplineId: 'basket', period: '2026-10', markedBy: 'user-secretary' });
    const account = await (await send('GET', accountPath, 'secretary')).json();
    expect(account.activityPauses).toEqual([{ disciplineId: 'basket', period: '2026-10', markedOn: '2026-10-05' }]);
    const october = account.owed.find((entry: { period: string }) => entry.period === '2026-10');
    expect(october.concepts.map((concept: { kind: string; disciplineId?: string }) => `${concept.kind}:${concept.disciplineId ?? ''}`)).toEqual(['socialFee:', 'activityFee:volley']);
  });

  it('undoes the mark and brings the fee back', async () => {
    await send('POST', pauses, 'secretary', { disciplineId: 'basket' });
    expect((await send('DELETE', `${pauses}/basket`, 'secretary')).status).toBe(204);
    const account = await (await send('GET', accountPath, 'secretary')).json();
    expect(account.activityPauses).toEqual([]);
    const october = account.owed.find((entry: { period: string }) => entry.period === '2026-10');
    expect(october.concepts).toContainEqual({ kind: 'activityFee', period: '2026-10', disciplineId: 'basket' });
  });

  it('answers 400 for a missing discipline, 404 for an unknown member and 409 for every refusal', async () => {
    expect((await send('POST', pauses, 'secretary', {})).status).toBe(400);
    expect((await send('POST', pauses, 'secretary', { disciplineId: 3 })).status).toBe(400);
    expect((await send('POST', '/api/payments/members/nobody/activity-pauses', 'secretary', { disciplineId: 'basket' })).status).toBe(404);
    expect((await send('DELETE', '/api/payments/members/nobody/activity-pauses/basket', 'secretary')).status).toBe(404);

    const notIn = await send('POST', pauses, 'secretary', { disciplineId: 'tennis' });
    expect(notIn.status).toBe(409);
    expect((await notIn.json()).message).toMatch(/no active membership/i);

    expect((await send('POST', pauses, 'secretary', { disciplineId: 'basket' })).status).toBe(201);
    expect((await send('POST', pauses, 'secretary', { disciplineId: 'basket' })).status).toBe(409);
    expect((await send('DELETE', `${pauses}/volley`, 'secretary')).status).toBe(409);
  });

  it('refuses a month whose fee is already paid', async () => {
    const paid = await send('POST', '/api/payments', 'secretary', {
      memberId: MEMBER_ID,
      concepts: [{ kind: 'socialFee', period: '2026-10' }, { kind: 'activityFee', period: '2026-10', disciplineId: 'basket' }],
      method: 'cash',
      requestId: 'request-api-pause-1',
    });
    expect(paid.status).toBe(201);
    const response = await send('POST', pauses, 'secretary', { disciplineId: 'basket' });
    expect(response.status).toBe(409);
    expect((await response.json()).message).toMatch(/already paid/i);
  });
});
