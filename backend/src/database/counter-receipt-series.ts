import { AsyncLocalStorage } from 'node:async_hooks';
import type pg from 'pg';
import type { ReceiptSeries } from '../shared/receipt-series.js';
import { receiptCounter } from './receipt-counter.js';
import { withTransaction } from './transaction.js';

/**
 * TRANSITION ONLY. Payments take their receipt numbers from the counter inside their own transaction. Trial classes
 * and rentals are still JSON files and still ask a `ReceiptSeries` for the number to start from, so this adapter
 * gives them the same counter without touching their services:
 *
 * - `exclusive` opens a transaction and locks the counter row. Every payment, trial class and rental queues on that
 *   one lock, so no two of them can take the same number, in this process or any other.
 * - `highest` answers the counter's value (the number last issued) from inside that transaction.
 * - When the work returns a record whose `receiptNumber` is above the counter, the counter is raised to it before the
 *   lock is released. A replay (an older number) or a failure leaves the counter alone, so the series stays gap-free.
 *
 * The one window left: the JSON write succeeds and the process dies before the commit, which leaves the counter one
 * behind that record. A JSON file cannot join a transaction; trial classes (T5) and rentals (T6) move to PostgreSQL and
 * call `receiptCounter.next(client)` in their own transaction, and this file is deleted with `receipt-series.ts`.
 */
export function createCounterReceiptSeries(pool: pg.Pool): ReceiptSeries {
  const held = new AsyncLocalStorage<{ floor: number }>();
  return {
    exclusive<T>(work: () => Promise<T>): Promise<T> {
      return withTransaction(pool, async (client) => {
        const { rows } = await client.query<{ last_number: number }>('SELECT last_number FROM receipt_counter FOR UPDATE');
        const result = await held.run({ floor: rows[0]!.last_number }, work);
        const issued = (result as { receiptNumber?: unknown } | undefined)?.receiptNumber;
        if (typeof issued === 'number') await receiptCounter.ensureAtLeast(client, issued);
        return result;
      });
    },
    async highest() {
      const store = held.getStore();
      if (!store) throw new Error('The receipt series can only be read inside exclusive work');
      return store.floor;
    },
  };
}
