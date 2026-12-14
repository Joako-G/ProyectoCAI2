import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createPublicCheckLimiter } from '../../src/modules/access/public-check-limiter.js';
import { createTestUsers, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';

const UNKNOWN = '30000000';
const KNOWN = '30111222';
const found = { result: 'green' as const, reason: 'up_to_date' as const, member: { memberNumber: '0001', name: 'Ana Prueba', unpaidPeriodCount: 0 } };
const missing = { result: 'red' as const, reason: 'not_found' as const };
const check = vi.fn(async (dni: string, _entry?: { method: 'dni' | 'face'; actorId: string }) => (dni === UNKNOWN ? missing : found));
const publishCheck = vi.fn();

let at = 5_000_000;
let server: Server;
let baseUrl: string;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const users = await createTestUsers();
  cleanup = users.cleanup;
  const greetings = { subscribe: () => () => undefined, publishCheck };
  const publicCheckLimiter = createPublicCheckLimiter({ now: () => at });
  server = await listenOnFetchSafePort(createApp({ ...users.app, accessService: { check }, greetings, publicCheckLimiter }));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await cleanup();
});

beforeEach(() => {
  check.mockClear();
  publishCheck.mockClear();
});

function post(body: unknown, cookie?: string) {
  return fetch(`${baseUrl}/api/access/check`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

const fromScreen = (dni: string) => ({ dni, source: 'public-screen' });

describe('POST /api/access/check source marker', () => {
  it('accepts the public screen marker and runs the same check as the staff', async () => {
    const response = await post(fromScreen(KNOWN), await signIn(baseUrl, 'secretary'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(found);
    expect(check).toHaveBeenCalledWith(KNOWN, { method: 'dni', actorId: 'user-secretary' });
    expect(publishCheck.mock.calls).toEqual([[{ type: 'start' }], [{ type: 'end' }]]);
  });

  it.each(['staff', 'Public-Screen', '', 'public screen', null, 7, true, {}])('rejects the unknown source %j with 400, without running the check', async (source) => {
    const response = await post({ dni: KNOWN, source }, await signIn(baseUrl, 'secretary'));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'validation_error', fieldErrors: { source: expect.any(String) } });
    expect(check).not.toHaveBeenCalled();
  });

  it('keeps the authorization of the check: 401 without a session and 403 to a teacher', async () => {
    expect((await post(fromScreen(KNOWN))).status).toBe(401);
    expect((await post(fromScreen(KNOWN), await signIn(baseUrl, 'teacher'))).status).toBe(403);
    expect(check).not.toHaveBeenCalled();
  });
});

describe('POST /api/access/check limiter', () => {
  it('locks the public screen after five unknown DNIs and does not run the check or tell the screen', async () => {
    const cookie = await signIn(baseUrl, 'secretary');
    for (let attempt = 0; attempt < 5; attempt += 1) expect((await post(fromScreen(UNKNOWN), cookie)).status).toBe(200);
    check.mockClear();
    publishCheck.mockClear();
    const locked = await post(fromScreen(KNOWN), cookie);
    expect(locked.status).toBe(429);
    expect(locked.headers.get('retry-after')).toBe('60');
    expect(await locked.json()).toMatchObject({ error: 'too_many_attempts', retryAfterSeconds: 60 });
    expect(check).not.toHaveBeenCalled();
    expect(publishCheck).not.toHaveBeenCalled();
  });

  it('does not echo the typed DNI in the locked answer', async () => {
    const cookie = await signIn(baseUrl, 'secretary');
    for (let attempt = 0; attempt < 5; attempt += 1) await post(fromScreen(UNKNOWN), cookie);
    expect(await (await post(fromScreen('30999888'), cookie)).text()).not.toContain('30999888');
  });

  it('opens again after the window', async () => {
    const cookie = await signIn(baseUrl, 'secretary');
    for (let attempt = 0; attempt < 5; attempt += 1) await post(fromScreen(UNKNOWN), cookie);
    expect((await post(fromScreen(KNOWN), cookie)).status).toBe(429);
    at += 60_000;
    expect((await post(fromScreen(KNOWN), cookie)).status).toBe(200);
  });

  it('counts only consecutive unknown DNIs: a member that is found starts the count again', async () => {
    const cookie = await signIn(baseUrl, 'secretary');
    for (let attempt = 0; attempt < 4; attempt += 1) await post(fromScreen(UNKNOWN), cookie);
    expect((await post(fromScreen(KNOWN), cookie)).status).toBe(200);
    for (let attempt = 0; attempt < 5; attempt += 1) expect((await post(fromScreen(UNKNOWN), cookie)).status).toBe(200);
    expect((await post(fromScreen(UNKNOWN), cookie)).status).toBe(429);
  });

  it('never limits the staff checks, which carry no source, even after the public screen locked', async () => {
    const cookie = await signIn(baseUrl, 'secretary');
    for (let attempt = 0; attempt < 12; attempt += 1) expect((await post({ dni: UNKNOWN }, cookie)).status).toBe(200);
    for (let attempt = 0; attempt < 5; attempt += 1) await post(fromScreen(UNKNOWN), cookie);
    expect((await post(fromScreen(KNOWN), cookie)).status).toBe(429);
    expect((await post({ dni: UNKNOWN }, cookie)).status).toBe(200);
    expect((await post({ dni: KNOWN }, cookie)).status).toBe(200);
  });

  it('keeps each session apart: another sign-in is not locked by this one', async () => {
    const first = await signIn(baseUrl, 'secretary');
    for (let attempt = 0; attempt < 5; attempt += 1) await post(fromScreen(UNKNOWN), first);
    expect((await post(fromScreen(KNOWN), first)).status).toBe(429);
    expect((await post(fromScreen(KNOWN), await signIn(baseUrl, 'head_secretary'))).status).toBe(200);
  });

  it('does not count a check that failed on the server', async () => {
    const cookie = await signIn(baseUrl, 'secretary');
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      check.mockRejectedValueOnce(new Error('database down'));
      expect((await post(fromScreen(KNOWN), cookie)).status).toBe(500);
    }
    spy.mockRestore();
    expect((await post(fromScreen(KNOWN), cookie)).status).toBe(200);
  });
});
