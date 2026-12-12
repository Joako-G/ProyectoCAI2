import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createHistoryService } from '../../src/modules/history/history.service.js';
import type { HistoryRepository } from '../../src/modules/history/history.repository.js';
import type { HistoryMonth } from '../../src/modules/history/history.types.js';
import type { Role } from '../../src/modules/users/user.types.js';
import { createUsersFile, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';

const month: HistoryMonth = {
  period: '2025-09', sheetName: 'SEPT', labels: ['RECIBO', 'FECHA', 'APELLIDO Y NOMBRE', 'TOTAL'], moneyFirst: 3, receiptCount: 1, columnTotals: [500], sourceFile: 'x.xlsx', importedAt: '2026-12-11T15:00:00.000Z',
};
const row = { rowNumber: 2, receiptNumber: '1', date: '2025-09-01', name: 'Ana Perez', dni: '12345678', total: 500, cells: [1, '2025-09-01', 'Ana Perez', 500] };

let baseUrl: string;
let server: Server;
let repository: HistoryRepository;
const cookies = {} as Record<Role, string>;
const cleanups: Array<() => Promise<void>> = [];

beforeEach(async () => {
  const users = await createUsersFile();
  cleanups.push(users.cleanup);
  repository = {
    replaceAll: vi.fn(),
    listMonths: vi.fn(async () => [month]),
    getMonth: vi.fn(async (period: string) => (period === month.period ? { month, rows: [row] } : undefined)),
    search: vi.fn(async () => [{ ...row, period: month.period, sheetName: month.sheetName }]),
  };
  server = await listenOnFetchSafePort(createApp({ storePath: users.storePath, historyService: createHistoryService({ repository }) }));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const role of ['head_secretary', 'secretary', 'teacher'] as const) cookies[role] = await signIn(baseUrl, role);
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  while (cleanups.length > 0) await cleanups.pop()!();
});

const get = (path: string, role?: Role) => fetch(`${baseUrl}${path}`, { headers: role ? { cookie: cookies[role] } : {} });
const PATHS = ['/api/history/months', '/api/history/months/2025-09', '/api/history/search?q=Ana'];

describe('history API: authorization', () => {
  it.each(PATHS)('answers 401 without a session and 403 to a teacher on %s, without reading anything', async (path) => {
    expect((await get(path)).status).toBe(401);
    expect((await get(path, 'teacher')).status).toBe(403);
    expect(repository.listMonths).not.toHaveBeenCalled();
    expect(repository.getMonth).not.toHaveBeenCalled();
    expect(repository.search).not.toHaveBeenCalled();
  });

  it.each(PATHS)('lets the secretary and the head secretary read %s', async (path) => {
    expect((await get(path, 'secretary')).status).toBe(200);
    expect((await get(path, 'head_secretary')).status).toBe(200);
  });

  it('offers no way to write: other methods find no route', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      for (const path of ['/api/history/months', '/api/history/months/2025-09', '/api/history/search']) {
        const response = await fetch(`${baseUrl}${path}`, { method, headers: { cookie: cookies.head_secretary, 'content-type': 'application/json' }, body: method === 'DELETE' ? undefined : '{}' });
        expect(response.status).toBe(404);
      }
    }
    expect(repository.replaceAll).not.toHaveBeenCalled();
  });
});

describe('history API: reading', () => {
  it('lists the months with their labels and totals', async () => {
    expect(await (await get('/api/history/months', 'secretary')).json()).toEqual([month]);
  });

  it('returns the rows of a month with that month, and 404 for one that was not imported', async () => {
    expect(await (await get('/api/history/months/2025-09', 'secretary')).json()).toEqual({ month, rows: [row] });
    expect((await get('/api/history/months/2027-01', 'secretary')).status).toBe(404);
    expect((await get('/api/history/months/sept', 'secretary')).status).toBe(400);
  });

  it('searches across months and answers 400 to a search that is too short', async () => {
    const found = await (await get('/api/history/search?q=Ana', 'secretary')).json() as { results: unknown[]; truncated: boolean };
    expect(found).toEqual({ results: [{ ...row, period: '2025-09', sheetName: 'SEPT' }], truncated: false });
    expect((await get('/api/history/search?q=a', 'secretary')).status).toBe(400);
    expect((await get('/api/history/search', 'secretary')).status).toBe(400);
  });
});
