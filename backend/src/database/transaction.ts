import type pg from 'pg';

/**
 * What a repository needs to run SQL: both the pool and a transaction client satisfy it. A repository takes a
 * `Queryable` so the same code runs on its own or inside a caller's `withTransaction`.
 */
export type Queryable = Pick<pg.PoolClient, 'query'>;

/**
 * Runs `work` on one connection inside BEGIN/COMMIT. If `work` throws, the transaction is rolled back and the same
 * error is rethrown. The connection is always released.
 *
 * Nesting is NOT supported: an inner `withTransaction(pool, ...)` takes another connection and a separate
 * transaction, so it neither sees the outer one's uncommitted rows nor rolls back with it. Pass the outer `client`
 * down instead.
 */
export async function withTransaction<T>(pool: pg.Pool, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    // A failed ROLLBACK (a dead connection) must not hide the original error.
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
