import { describe, expect, it } from 'vitest';
import { createPgExpenseRepository } from '../../src/modules/expenses/pg-expense.repository.js';
import type { Expense } from '../../src/modules/expenses/expense.types.js';
import { usePostgres } from '../helpers/postgres.js';

const expense = (overrides: Partial<Expense> = {}): Expense => ({
  id: 'e1',
  date: '2026-10-01',
  amount: 100,
  category: 'other',
  description: 'Algo',
  createdBy: 'u1',
  createdAt: '2026-10-01T15:00:00.000Z',
  ...overrides,
});

describe('PostgreSQL expense repository', () => {
  const db = usePostgres();
  const repository = () => createPgExpenseRepository(db.pool);
  const insertRaw = (overrides: { id?: string; amount?: number; category?: string; date?: string } = {}) =>
    db.pool.query(
      `INSERT INTO expenses (id, date, amount, category, description, created_by, created_at)
       VALUES ($1, $2, $3, $4, 'Algo', 'u1', '2026-10-01T15:00:00Z')`,
      [overrides.id ?? 'e1', overrides.date ?? '2026-10-01', overrides.amount ?? 100, overrides.category ?? 'other'],
    );

  it('reads an empty table as no expenses and appends in the order they were added', async () => {
    expect(await repository().list()).toEqual([]);
    const later = expense({ id: 'e2', date: '2026-09-01' });
    await repository().add(expense());
    await repository().add(later);
    expect(await repository().list()).toEqual([expense(), later]);
  });

  it('keeps the largest accepted amount', async () => {
    await repository().add(expense({ amount: 9_999_999_999 }));
    expect((await repository().list())[0]!.amount).toBe(9_999_999_999);
  });

  it('reads the date as the same calendar day whatever the server time zone', async () => {
    await repository().add(expense({ date: '2026-01-01' }));
    expect((await repository().list())[0]!.date).toBe('2026-01-01');
  });

  it('refuses a second expense with the same id', async () => {
    await repository().add(expense());
    await expect(repository().add(expense({ description: 'Otro' }))).rejects.toThrow();
    expect(await repository().list()).toEqual([expense()]);
  });

  it.each([
    ['a zero amount', { amount: 0 }],
    ['a negative amount', { amount: -5 }],
    ['an unknown category', { category: 'food' }],
  ])('refuses to store %s', async (_name, overrides) => {
    await expect(insertRaw(overrides)).rejects.toThrow();
  });
});
