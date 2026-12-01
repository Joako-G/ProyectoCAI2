import { describe, expect, it } from 'vitest';
import { describeAccountDebt } from './account-debt-format';

const upcoming = { period: '2026-12', dueDate: '2026-12-11' };

describe('describeAccountDebt', () => {
  it('tells the due month from the one about to fall due', () => {
    expect(describeAccountDebt({ dueMonthCount: 1, upcoming })).toBe('1 cuota vencida · 1 por vencer (vence el 11/12/2026)');
  });

  it('uses the plural for several due months', () => {
    expect(describeAccountDebt({ dueMonthCount: 2, upcoming: null })).toBe('2 cuotas vencidas');
  });

  it('says only what is about to fall due when nothing is due', () => {
    expect(describeAccountDebt({ dueMonthCount: 0, upcoming })).toBe('1 por vencer (vence el 11/12/2026)');
  });

  it('is empty when nothing is owed', () => {
    expect(describeAccountDebt({ dueMonthCount: 0, upcoming: null })).toBe('');
  });

  it('writes the date as dd/mm/aaaa', () => {
    expect(describeAccountDebt({ dueMonthCount: 0, upcoming: { period: '2027-01', dueDate: '2027-01-05' } })).toBe('1 por vencer (vence el 05/01/2027)');
  });
});
