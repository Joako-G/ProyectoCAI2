import { describe, expect, it } from 'vitest';
import { ApiError } from '../../members/services/members-api';
import { buildRow, SEPT_ROWS } from '../test/fixtures';
import { describeLoadError, describeSearchError, formatCell, formatHistoryAmount, groupByDate } from './history-format';

describe('formatHistoryAmount', () => {
  it('formats pesos like the rest of the app and keeps real decimals', () => {
    expect(formatHistoryAmount(15000)).toBe('$ 15.000');
    expect(formatHistoryAmount(2500.5)).toBe('$ 2.500,5');
    expect(formatHistoryAmount(0)).toBe('$ 0');
  });
});

describe('formatCell', () => {
  it('shows an ISO date as day/month/year', () => {
    expect(formatCell('2025-09-01', false)).toBe('01/09/2025');
  });

  it('shows an amount in a money column as pesos and leaves an empty cell empty', () => {
    expect(formatCell(5000, true)).toBe('$ 5.000');
    expect(formatCell(null, true)).toBe('');
    expect(formatCell(null, false)).toBe('');
  });

  it('shows a number outside the money columns as typed, without thousands separators', () => {
    expect(formatCell(12345678, false)).toBe('12345678');
    expect(formatCell(70001, false)).toBe('70001');
  });

  it('shows text as written, even when it holds an amount-like word', () => {
    expect(formatCell('BASQ,M', false)).toBe('BASQ,M');
    expect(formatCell('SALDO REC 1500', true)).toBe('SALDO REC 1500');
  });
});

describe('groupByDate', () => {
  it('groups the receipts by date in the order each date first appears, with the sum of each money column', () => {
    const groups = groupByDate(SEPT_ROWS, 8);
    expect(groups.map((group) => [group.date, group.rows.length])).toEqual([['2025-09-01', 2], ['2025-09-02', 1]]);
    expect(groups[0]!.totals).toEqual([0, 3500, 0, 0, 700, 4200]);
    expect(groups[1]!.totals).toEqual([0, 0, 0, 0, 500, 500]);
  });

  it('puts the receipts without a date in a last group of their own', () => {
    const rows = [buildRow({ date: null, amounts: [null, 300, null, null, null, 300] }), ...SEPT_ROWS];
    const groups = groupByDate(rows, 8);
    expect(groups.map((group) => group.date)).toEqual(['2025-09-01', '2025-09-02', null]);
    expect(groups[2]!.totals[1]).toBe(300);
  });

  it('adds decimals without float noise', () => {
    const rows = [buildRow({ amounts: [null, 0.1, null, null, null, 0.1] }), buildRow({ rowNumber: 3, amounts: [null, 0.2, null, null, null, 0.2] })];
    expect(groupByDate(rows, 8)[0]!.totals[1]).toBe(0.3);
  });

  it('returns no groups for no rows', () => {
    expect(groupByDate([], 8)).toEqual([]);
  });
});

describe('error copy', () => {
  it('explains a missing permission and a network failure in Spanish', () => {
    expect(describeLoadError(new ApiError(403, 'forbidden', 'x'))).toBe('No tiene permiso para ver el histórico.');
    expect(describeLoadError(new Error('network'))).toMatch(/conexión|servidor/i);
    expect(describeLoadError(new ApiError(500, 'internal_error', 'x'))).toBe('Intente de nuevo.');
  });

  it('explains a failed search', () => {
    expect(describeSearchError(new ApiError(400, 'validation_error', 'x'))).toBe('Escriba al menos 2 caracteres para buscar.');
    expect(describeSearchError(new ApiError(500, 'internal_error', 'x'))).toBe('Intente de nuevo.');
  });
});
