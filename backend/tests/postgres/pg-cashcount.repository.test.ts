import { describe, expect, it } from 'vitest';
import { createPgCashCountRepository } from '../../src/modules/cashcount/pg-cashcount.repository.js';
import { cashCount, cashCountContract } from '../cashcount/cashcount.contract.js';
import { describeRepositoryContract, usePostgres } from '../helpers/postgres.js';

describeRepositoryContract('pg cash counts', (pool) => createPgCashCountRepository(pool), cashCountContract);

describe('PostgreSQL cash counts table', () => {
  const db = usePostgres();
  const insertRaw = (expected: unknown, overrides: { id?: string; date?: string; counted?: number } = {}) =>
    db.pool.query(
      `INSERT INTO cash_counts (id, business_date, expected, counted_cash, variance, closed_by, closed_at)
       VALUES ($1, $2, $3::jsonb, $4, 0, 'user-head', '2026-10-05T21:00:00Z')`,
      [overrides.id ?? 'c1', overrides.date ?? '2026-10-05', JSON.stringify(expected), overrides.counted ?? 1000],
    );

  it('allows one close per business date', async () => {
    await insertRaw(cashCount().expected);
    await expect(insertRaw(cashCount().expected, { id: 'c2' })).rejects.toThrow();
  });

  it('refuses negative counted cash', async () => {
    await expect(insertRaw(cashCount().expected, { counted: -1 })).rejects.toThrow();
  });

  it('refuses to read a stored close whose snapshot has the wrong shape', async () => {
    await insertRaw({ total: 1 });
    await expect(createPgCashCountRepository(db.pool).list()).rejects.toThrow(/Invalid cash counts/);
  });

  it('refuses to read a stored close with an unknown income concept', async () => {
    await insertRaw({ ...cashCount().expected, byConcept: [{ concept: 'bitcoin', total: 1 }] });
    await expect(createPgCashCountRepository(db.pool).list()).rejects.toThrow(/Invalid cash counts/);
  });

  it('reads the business date as the same calendar day whatever the server time zone', async () => {
    await createPgCashCountRepository(db.pool).insertIfDayOpen(cashCount({ businessDate: '2026-01-01' }));
    expect((await createPgCashCountRepository(db.pool).list())[0]!.businessDate).toBe('2026-01-01');
  });
});
