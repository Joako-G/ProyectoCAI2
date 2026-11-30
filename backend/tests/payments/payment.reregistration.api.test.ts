import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createUsersFile, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { MEMBER_ID, createTestContext, membership } from './payment.helpers.js';

let baseUrl: string;
let server: Server;
let cookie: string;
const cleanups: Array<() => Promise<void>> = [];
let sequence = 0;

// 2026-11-28: September was paid, October is past due and November is due: the member is deregistered.
beforeEach(async () => {
  const users = await createUsersFile();
  const context = await createTestContext({
    now: () => new Date('2026-11-28T15:00:00Z'),
    memberships: [membership('basket', '2026-09-01')],
    withDeregistrations: true,
  });
  cleanups.push(users.cleanup, context.cleanup);
  await context.service.register(
    MEMBER_ID,
    { method: 'cash', concepts: [{ kind: 'socialFee', period: '2026-09' }, { kind: 'activityFee', period: '2026-09', disciplineId: 'basket' }] },
    'user-secretary',
  );
  await context.deregistrations!.evaluate();
  server = await listenOnFetchSafePort(createApp({ storePath: users.storePath, paymentService: context.service }));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  cookie = await signIn(baseUrl, 'secretary');
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  while (cleanups.length > 0) await cleanups.pop()!();
});

function send(method: string, path: string, body?: unknown) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'content-type': 'application/json', cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('payments API: re-registration needs the old debt paid', () => {
  it('answers 409 to a registration while an old month is owed, and says so in the account', async () => {
    const account = await (await send('GET', `/api/payments/members/${MEMBER_ID}/account`)).json();
    expect(account).toMatchObject({ standing: 'deregistered', enrollmentAvailable: false });

    const payload = { memberId: MEMBER_ID, concepts: [{ kind: 'enrollment' }], registration: {} };
    const preview = await send('POST', '/api/payments/preview', payload);
    expect(preview.status).toBe(409);
    const response = await send('POST', '/api/payments', { ...payload, method: 'cash', requestId: `request-${++sequence}-reregister` });
    expect(response.status).toBe(409);
    expect(JSON.stringify(await response.json())).toContain('Pay the previous debt first');
  });

  it('registers again once the old months are paid, as a first-time member', async () => {
    // Frozen at October (September was paid late, after the member had already reached the threshold).
    const october = [{ kind: 'socialFee', period: '2026-10' }, { kind: 'activityFee', period: '2026-10', disciplineId: 'basket' }];
    expect((await send('POST', '/api/payments', { memberId: MEMBER_ID, concepts: october, method: 'cash', requestId: `request-${++sequence}-october` })).status).toBe(201);
    const open = await (await send('GET', `/api/payments/members/${MEMBER_ID}/account`)).json();
    expect(open).toMatchObject({ enrollmentAvailable: true, standing: 'deregistered', reregistration: { period: '2026-11' } });

    const concepts = [{ kind: 'enrollment' }, { kind: 'socialFee', period: '2026-11' }, { kind: 'activityFee', period: '2026-11', disciplineId: 'basket' }];
    const response = await send('POST', '/api/payments', { memberId: MEMBER_ID, concepts, registration: {}, method: 'cash', requestId: `request-${++sequence}-reregister` });
    expect(response.status).toBe(201);
    expect((await response.json()).total).toBe(50_000);
    expect(await (await send('GET', `/api/payments/members/${MEMBER_ID}/account`)).json()).toMatchObject({ standing: 'up_to_date', enrollmentAvailable: false });
  });
});
