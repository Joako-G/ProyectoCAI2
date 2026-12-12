import { describe, expect, it, vi } from 'vitest';
import { createHistoryService, MAX_SEARCH_RESULTS } from '../../src/modules/history/history.service.js';
import type { HistoryRepository } from '../../src/modules/history/history.repository.js';
import type { HistoryMonth, HistorySearchHit } from '../../src/modules/history/history.types.js';
import { NotFoundError, ValidationError } from '../../src/shared/errors.js';

const month: HistoryMonth = {
  period: '2025-09', sheetName: 'SEPT', labels: ['RECIBO', 'TOTAL'], moneyFirst: 1, receiptCount: 0, columnTotals: [0], sourceFile: 'x.xlsx', importedAt: '2026-12-11T15:00:00.000Z',
};

const hit = (rowNumber: number): HistorySearchHit => ({
  period: '2025-09', sheetName: 'SEPT', rowNumber, receiptNumber: String(rowNumber), date: null, name: 'Ana', dni: null, total: null, cells: [],
});

function fakeRepository(hits: HistorySearchHit[] = []) {
  const repository: HistoryRepository = {
    replaceAll: vi.fn(),
    listMonths: vi.fn(async () => [month]),
    getMonth: vi.fn(async (period: string) => (period === month.period ? { month, rows: [] } : undefined)),
    search: vi.fn(async (_query, limit: number) => hits.slice(0, limit)),
  };
  return repository;
}

describe('history service', () => {
  it('lists the months', async () => {
    expect(await createHistoryService({ repository: fakeRepository() }).months()).toEqual([month]);
  });

  it('returns a month and refuses a malformed or unknown period', async () => {
    const service = createHistoryService({ repository: fakeRepository() });
    expect(await service.month('2025-09')).toEqual({ month, rows: [] });
    await expect(service.month('sept')).rejects.toBeInstanceOf(ValidationError);
    await expect(service.month('2027-01')).rejects.toBeInstanceOf(NotFoundError);
  });

  it.each([[undefined], [''], ['   '], ['a']])('refuses a search of %j: too short to mean anything', async (q) => {
    await expect(createHistoryService({ repository: fakeRepository() }).search(q)).rejects.toBeInstanceOf(ValidationError);
  });

  it('searches digits (dots and spaces removed) as a receipt number or DNI and anything else as a name', async () => {
    const repository = fakeRepository();
    const service = createHistoryService({ repository });
    await service.search('12.345 678');
    await service.search('  Ana Perez ');
    expect(repository.search).toHaveBeenNthCalledWith(1, { kind: 'digits', digits: '12345678' }, MAX_SEARCH_RESULTS + 1);
    expect(repository.search).toHaveBeenNthCalledWith(2, { kind: 'name', text: 'Ana Perez' }, MAX_SEARCH_RESULTS + 1);
  });

  it('says when there are more matches than it returns', async () => {
    const many = Array.from({ length: MAX_SEARCH_RESULTS + 1 }, (_value, index) => hit(index + 2));
    const full = await createHistoryService({ repository: fakeRepository(many) }).search('Ana');
    expect(full.results).toHaveLength(MAX_SEARCH_RESULTS);
    expect(full.truncated).toBe(true);
    const few = await createHistoryService({ repository: fakeRepository(many.slice(0, 3)) }).search('Ana');
    expect(few).toEqual({ results: many.slice(0, 3), truncated: false });
  });
});
