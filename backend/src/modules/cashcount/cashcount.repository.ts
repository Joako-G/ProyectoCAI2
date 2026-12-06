import type { CashCount } from './cashcount.types.js';

export interface CashCountRepository {
  /** Every close, in the order they were stored. Rejects a stored close with the wrong shape. */
  list(): Promise<CashCount[]>;
  /**
   * Stores the close unless its business date already has one, as one atomic step (no read-then-write race).
   * Rejects with a `ConflictError` ("The day … is already closed") when the date is taken; the first close is kept.
   */
  insertIfDayOpen(cashCount: CashCount): Promise<CashCount>;
}
