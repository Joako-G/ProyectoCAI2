import type { Queryable } from './transaction.js';

/**
 * The gap-free receipt series (table `receipt_counter`, migration 004). Both operations belong inside the caller's
 * transaction: the row lock taken here is held until the caller commits or rolls back, which is what keeps the
 * numbers consecutive.
 */
export const receiptCounter = {
  /** Takes the next receipt number. Call it in the same transaction as the insert that uses it. */
  async next(client: Queryable): Promise<number> {
    const result = await client.query<{ last_number: number }>('UPDATE receipt_counter SET last_number = last_number + 1 RETURNING last_number');
    return result.rows[0]!.last_number;
  },

  /** Raises the counter to at least `number` (the importer sets it to the highest imported receipt). Never lowers it. */
  async ensureAtLeast(client: Queryable, number: number): Promise<void> {
    await client.query('UPDATE receipt_counter SET last_number = GREATEST(last_number, $1)', [number]);
  },
};
