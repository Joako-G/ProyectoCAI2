import { describe, expect, it } from 'vitest';
import { receiptCounter } from '../../src/database/receipt-counter.js';
import { withTransaction } from '../../src/database/transaction.js';
import { usePostgres } from '../helpers/postgres.js';

describe('receipt counter', () => {
  const db = usePostgres();
  const next = () => withTransaction(db.pool, (client) => receiptCounter.next(client));
  const last = async () => (await db.pool.query<{ last_number: number }>('SELECT last_number FROM receipt_counter')).rows[0]!.last_number;

  it('starts at zero with exactly one row', async () => {
    expect(await last()).toBe(0);
    expect((await db.pool.query('SELECT 1 FROM receipt_counter')).rowCount).toBe(1);
  });

  it('refuses a second row', async () => {
    await expect(db.pool.query('INSERT INTO receipt_counter (id, last_number) VALUES (false, 5)')).rejects.toThrow();
  });

  it('hands out 1, 2, 3 in order', async () => {
    expect([await next(), await next(), await next()]).toEqual([1, 2, 3]);
  });

  it('leaves no gap when the transaction that took a number rolls back', async () => {
    expect(await next()).toBe(1);
    await expect(
      withTransaction(db.pool, async (client) => {
        expect(await receiptCounter.next(client)).toBe(2);
        throw new Error('insert failed');
      }),
    ).rejects.toThrow('insert failed');
    expect(await next()).toBe(2);
  });

  it('gives concurrent transactions distinct consecutive numbers', async () => {
    const numbers = await Promise.all(Array.from({ length: 12 }, () => next()));
    expect([...numbers].sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, index) => index + 1));
  });

  it('ensureAtLeast raises the counter and never lowers it', async () => {
    await withTransaction(db.pool, (client) => receiptCounter.ensureAtLeast(client, 40));
    expect(await last()).toBe(40);
    await withTransaction(db.pool, (client) => receiptCounter.ensureAtLeast(client, 10));
    expect(await last()).toBe(40);
    expect(await next()).toBe(41);
  });
});
