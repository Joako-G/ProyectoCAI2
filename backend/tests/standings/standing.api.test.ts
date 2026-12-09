import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createStandingService } from '../../src/modules/standings/standing.service.js';
import { createStandingRefresh } from '../../src/modules/standings/standing.checks.js';
import { createUsersFile, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { basket, paid, person, setupStandings } from './standing.helpers.js';

let server: Server;
let baseUrl: string;
const cleanups: Array<() => Promise<void>> = [];
const cookies = {} as Record<'head_secretary' | 'secretary' | 'teacher', string>;

beforeAll(async () => {
  const users = await createUsersFile();
  const context = await setupStandings(
    [person('a', '1'), person('b', '2'), person('ok', '3')],
    [basket('a', '2026-10-01'), basket('b', '2026-10-01'), basket('ok', '2026-10-01')],
    [paid('b', '2026-10-04', ['2026-10']), paid('ok', '2026-10-04', ['2026-10', '2026-11'])],
    '2026-11-20T15:00:00Z',
  );
  cleanups.push(users.cleanup, context.cleanup);
  const service = createStandingService({
    repository: context.repository,
    members: { list: async () => context.state.members },
    memberships: { list: async () => context.state.memberships },
    payments: { list: async () => context.state.payments },
    pricing: { get: async () => context.state.pricing },
    deregistrations: context.deregistrations,
    // b still owes November: the live debt notices list it, so the debtor stays in the list.
    notices: { debtNotices: async () => ({ asOf: '2026-11-20', rows: [{ memberId: 'b', memberNumber: '2', name: 'x', standing: 'debtor', unpaidPeriodCount: 1, dueMonthCount: 1, upcoming: null, total: 40000, recipient: 'member', recipientName: 'x', recipientContact: '1', link: null, numberIssue: true }] }) },
    now: () => context.state.now,
  });
  server = await listenOnFetchSafePort(createApp({
    storePath: users.storePath,
    standingService: { debtors: service.debtors, history: service.history, refresh: createStandingRefresh({ deregistrations: context.deregistrations, standings: service, log: () => undefined }) },
  }));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const role of ['head_secretary', 'secretary', 'teacher'] as const) cookies[role] = await signIn(baseUrl, role);
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const cleanup of cleanups) await cleanup();
});

const get = (path: string, role: keyof typeof cookies) => fetch(`${baseUrl}${path}`, { headers: { cookie: cookies[role] } });
const post = (path: string, role: keyof typeof cookies) => fetch(`${baseUrl}${path}`, { method: 'POST', headers: { cookie: cookies[role], 'content-type': 'application/json' }, body: '{}' });

describe('authorization of /api/standings', () => {
  it('answers 401 without a session and 403 to a teacher', async () => {
    for (const [method, path] of [['GET', '/api/standings/debtors'], ['GET', '/api/standings/members/a/history'], ['POST', '/api/standings/refresh']] as const) {
      expect((await fetch(`${baseUrl}${path}`, { method })).status).toBe(401);
    }
    expect((await get('/api/standings/debtors', 'teacher')).status).toBe(403);
    expect((await get('/api/standings/members/a/history', 'teacher')).status).toBe(403);
    expect((await post('/api/standings/refresh', 'teacher')).status).toBe(403);
  });

  it('lets a secretary read but not refresh', async () => {
    expect((await get('/api/standings/debtors', 'secretary')).status).toBe(200);
    expect((await get('/api/standings/members/a/history', 'secretary')).status).toBe(200);
    expect((await post('/api/standings/refresh', 'secretary')).status).toBe(403);
  });
});

describe('the standings endpoints', () => {
  it('shows nothing before the first run', async () => {
    expect(await (await get('/api/standings/debtors', 'secretary')).json()).toEqual({ evaluatedAt: null, rows: [] });
  });

  it('refreshes now for the head secretary and then lists the debtors, deregistered first', async () => {
    const refreshed = await post('/api/standings/refresh', 'head_secretary');
    expect(refreshed.status).toBe(200);
    expect(await refreshed.json()).toEqual({ evaluatedAt: '2026-11-20T15:00:00.000Z', changed: 3 });

    const body = (await (await get('/api/standings/debtors', 'secretary')).json()) as { evaluatedAt: string; rows: Array<Record<string, unknown>> };
    expect(body.evaluatedAt).toBe('2026-11-20T15:00:00.000Z');
    expect(body.rows.map((row) => [row.memberNumber, row.standing, row.since, row.dueMonths, row.lastPayment])).toEqual([
      ['1', 'deregistered', '2026-11-11', 2, null],
      ['2', 'debtor', '2026-11-11', 1, '2026-10-04'],
    ]);
    expect(Object.keys(body.rows[0]!).sort()).toEqual(['dueMonths', 'lastPayment', 'link', 'memberId', 'memberNumber', 'name', 'numberIssue', 'recipient', 'recipientName', 'since', 'standing', 'totalOwed']);
  });

  it('answers the history of one member, newest first, and an empty one for an unknown member', async () => {
    // The database is emptied between tests, so this one makes its own run first.
    await post('/api/standings/refresh', 'head_secretary');
    expect(await (await get('/api/standings/members/a/history', 'secretary')).json()).toEqual({
      history: [{ memberId: 'a', from: null, to: 'deregistered', on: '2026-11-20', recordedAt: '2026-11-20T15:00:00.000Z' }],
    });
    expect(await (await get('/api/standings/members/nobody/history', 'secretary')).json()).toEqual({ history: [] });
  });

  it('answers 500 when the standing step fails, without leaking the cause', async () => {
    const users = await createUsersFile();
    cleanups.push(users.cleanup);
    const broken = await listenOnFetchSafePort(createApp({
      storePath: users.storePath,
      standingService: {
        debtors: async () => ({ evaluatedAt: null, rows: [] }),
        history: async () => [],
        refresh: async () => { throw new Error('C:\\secret\\path'); },
      },
    }));
    try {
      const url = `http://127.0.0.1:${(broken.address() as AddressInfo).port}`;
      const cookie = await signIn(url, 'head_secretary');
      const response = await fetch(`${url}/api/standings/refresh`, { method: 'POST', headers: { cookie } });
      expect(response.status).toBe(500);
      expect(JSON.stringify(await response.json())).not.toContain('secret');
    } finally {
      await new Promise<void>((resolve) => broken.close(() => resolve()));
    }
  });
});
