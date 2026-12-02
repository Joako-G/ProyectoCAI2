import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildPadronRow } from '../test/fixtures';
import { fetchPadron } from './padron-api';

afterEach(() => vi.unstubAllGlobals());

describe('fetchPadron', () => {
  it('asks for the status and the minimum months, and returns the rows', async () => {
    const fetchMock = vi.fn(async () => jsonResponse([buildPadronRow()]));
    vi.stubGlobal('fetch', fetchMock);
    const rows = await fetchPadron({ status: 'active', minMonths: 6, search: '' });
    expect(rows).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/padron?status=active&minMonths=6', expect.anything());
  });

  it('adds a trimmed search only when there is one, encoded', async () => {
    const fetchMock = vi.fn(async () => jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    await fetchPadron({ status: 'all', minMonths: 0, search: '  Ríos Paz ' });
    expect(fetchMock).toHaveBeenCalledWith('/api/padron?status=all&minMonths=0&search=R%C3%ADos+Paz', expect.anything());
  });
});
