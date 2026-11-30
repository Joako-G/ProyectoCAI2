import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildChange, buildDebtorList } from '../test/fixtures';
import { fetchDebtors, fetchStandingHistory, refreshStandings } from './standings-api';

afterEach(() => vi.unstubAllGlobals());

describe('standings api', () => {
  it('reads the debtors', async () => {
    const list = buildDebtorList();
    const fetchMock = vi.fn(async () => jsonResponse(list));
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchDebtors()).toEqual(list);
    expect(fetchMock).toHaveBeenCalledWith('/api/standings/debtors', { signal: undefined });
  });

  it('reads one member history and encodes the id', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ history: [buildChange()] }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchStandingHistory('a/b')).toEqual([buildChange()]);
    expect(fetchMock).toHaveBeenCalledWith('/api/standings/members/a%2Fb/history', { signal: undefined });
  });

  it('posts the refresh', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ evaluatedAt: '2026-11-28T15:00:00.000Z', changed: 2 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await refreshStandings()).toEqual({ evaluatedAt: '2026-11-28T15:00:00.000Z', changed: 2 });
    expect(fetchMock).toHaveBeenCalledWith('/api/standings/refresh', { method: 'POST' });
  });
});
