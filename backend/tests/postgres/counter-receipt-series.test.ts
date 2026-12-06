import { describe, expect, it } from 'vitest';
import { receiptCounter } from '../../src/database/receipt-counter.js';
import { createCounterReceiptSeries } from '../../src/database/counter-receipt-series.js';
import { withTransaction } from '../../src/database/transaction.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();

const counter = async () => (await db.pool.query<{ last_number: number }>('SELECT last_number FROM receipt_counter')).rows[0]!.last_number;

describe('receipt series backed by the shared counter', () => {
  it('starts every allocation from the number the counter holds', async () => {
    await db.pool.query('UPDATE receipt_counter SET last_number = 41');
    const series = createCounterReceiptSeries(db.pool);
    expect(await series.exclusive(async () => series.highest())).toBe(41);
  });

  it('raises the counter to the number the work issued', async () => {
    const series = createCounterReceiptSeries(db.pool);
    const issued = await series.exclusive(async () => ({ receiptNumber: (await series.highest()) + 1 }));
    expect(issued.receiptNumber).toBe(1);
    expect(await counter()).toBe(1);
    expect(await withTransaction(db.pool, (client) => receiptCounter.next(client))).toBe(2);
  });

  it('leaves the counter alone when the work issued nothing new (a replay) or failed', async () => {
    await db.pool.query('UPDATE receipt_counter SET last_number = 5');
    const series = createCounterReceiptSeries(db.pool);
    await series.exclusive(async () => ({ receiptNumber: 3 }));
    expect(await counter()).toBe(5);
    await expect(series.exclusive(async () => {
      throw new Error('disk full');
    })).rejects.toThrow('disk full');
    expect(await counter()).toBe(5);
    await expect(series.exclusive(async () => {
      await series.highest();
      throw new Error('after reading');
    })).rejects.toThrow('after reading');
    expect(await counter()).toBe(5);
  });

  it('runs concurrent allocations one at a time, never repeating a number', async () => {
    const series = createCounterReceiptSeries(db.pool);
    const allocate = () => series.exclusive(async () => {
      const floor = await series.highest();
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { receiptNumber: floor + 1 };
    });
    const numbers = (await Promise.all(Array.from({ length: 8 }, allocate))).map((entry) => entry.receiptNumber);
    expect([...numbers].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(await counter()).toBe(8);
  });

  it('shares the numbers with a payment taking them from the counter at the same time', async () => {
    const series = createCounterReceiptSeries(db.pool);
    const fromSeries = Array.from({ length: 4 }, () => series.exclusive(async () => ({ receiptNumber: (await series.highest()) + 1 })).then((entry) => entry.receiptNumber));
    const fromCounter = Array.from({ length: 4 }, () => withTransaction(db.pool, (client) => receiptCounter.next(client)));
    const numbers = await Promise.all([...fromSeries, ...fromCounter]);
    expect([...numbers].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  describe('highest', () => {
    it('is only available inside exclusive work', async () => {
      await expect(createCounterReceiptSeries(db.pool).highest()).rejects.toThrow(/exclusive/);
    });
  });
});
