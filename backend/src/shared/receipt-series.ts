/**
 * The one correlative series of receipt numbers shared by member payments and trial classes (rule 4 of the trial class
 * feature). Each writer keeps its own file, so the series reads the highest number of every file and hands out the next one.
 *
 * `exclusive` serializes the "read the highest number, then write" step of every writer that shares this object, so two
 * requests in this process can never take the same number. The two files are separate, so the write is not atomic across
 * them: the lock lives in memory and protects one backend process only. Two processes writing the same data folder (not
 * how the club runs the backend) could still allocate the same number; a database sequence would be the real fix.
 */
export interface ReceiptSeries {
  /** Runs `work` after every earlier `exclusive` call settled, and holds the series until it settles. */
  exclusive<T>(work: () => Promise<T>): Promise<T>;
  /** The highest receipt number stored by any writer of the series, 0 when none. Call it inside `exclusive`. */
  highest(): Promise<number>;
}

/** Reads the highest receipt number a writer has stored, annulled records included: numbers are never reused. */
export type HighestReceiptNumber = () => Promise<number>;

export function highestReceiptNumberOf(list: () => Promise<ReadonlyArray<{ receiptNumber: number }>>): HighestReceiptNumber {
  return async () => (await list()).reduce((highest, record) => Math.max(highest, record.receiptNumber), 0);
}

export function createReceiptSeries(sources: readonly HighestReceiptNumber[]): ReceiptSeries {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    exclusive<T>(work: () => Promise<T>): Promise<T> {
      const result = tail.then(work);
      // A failed allocation must not block the next one.
      tail = result.catch(() => undefined);
      return result;
    },
    async highest() {
      const numbers = await Promise.all(sources.map((source) => source()));
      return numbers.reduce((highest, number) => Math.max(highest, number), 0);
    },
  };
}
