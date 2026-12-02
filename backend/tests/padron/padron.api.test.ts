import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import type { PadronService } from '../../src/modules/padron/padron.service.js';
import { createUsersFile, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';

let server: Server;
let baseUrl: string;
let cleanup: () => Promise<void>;
const list = vi.fn<PadronService['list']>(async () => []);

beforeAll(async () => {
  const users = await createUsersFile();
  cleanup = users.cleanup;
  server = await listenOnFetchSafePort(createApp({ storePath: users.storePath, padronService: { list } }));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => list.mockClear());

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await cleanup();
});

const get = async (query = '', role: 'secretary' | 'head_secretary' | 'teacher' = 'secretary') =>
  fetch(`${baseUrl}/api/padron${query}`, { headers: { cookie: await signIn(baseUrl, role) } });

describe('GET /api/padron', () => {
  it('answers 401 without a session and 403 to a teacher, and reads nothing in either case', async () => {
    expect((await fetch(`${baseUrl}/api/padron`)).status).toBe(401);
    expect((await get('', 'teacher')).status).toBe(403);
    expect(list).not.toHaveBeenCalled();
  });

  it('lets both secretary roles read it, asking for active members with 6 months by default', async () => {
    for (const role of ['secretary', 'head_secretary'] as const) {
      expect((await get('', role)).status).toBe(200);
    }
    expect(list).toHaveBeenCalledWith({ status: 'active', minMonths: 6 });
  });

  it('passes the status, minimum months and search; "all" means no status filter', async () => {
    await get('?status=inactive&minMonths=0&search=Paz');
    expect(list).toHaveBeenLastCalledWith({ status: 'inactive', minMonths: 0, search: 'Paz' });
    await get('?status=all&minMonths=12');
    expect(list).toHaveBeenLastCalledWith({ minMonths: 12 });
  });

  it('rejects a bad status or minimum with 400 and reads nothing', async () => {
    for (const query of ['?status=ghost', '?minMonths=-1', '?minMonths=abc', '?minMonths=1.5', '?minMonths=1201']) {
      expect((await get(query)).status, query).toBe(400);
    }
    expect(list).not.toHaveBeenCalled();
  });

  it('returns what the service lists', async () => {
    list.mockResolvedValueOnce([{ memberId: 'm1', memberNumber: '0001', firstName: 'A', lastName: 'B', dni: '1', disciplines: [], memberSince: '2025-01-01', tenureMonths: 12, status: 'active' }]);
    const body = await (await get()).json() as Array<{ memberId: string }>;
    expect(body.map((row) => row.memberId)).toEqual(['m1']);
  });
});
