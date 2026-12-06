import { describe, expect, it } from 'vitest';
import { withTransaction, type Queryable } from '../../src/database/transaction.js';
import { usePostgres } from '../helpers/postgres.js';

describe('withTransaction', () => {
  const db = usePostgres();

  async function createScratch() {
    await db.pool.query('CREATE TABLE IF NOT EXISTS scratch (value integer NOT NULL)');
  }
  const count = async () => Number((await db.pool.query<{ n: string }>('SELECT count(*) AS n FROM scratch')).rows[0]!.n);
  const insert = (client: Queryable, value: number) => client.query('INSERT INTO scratch (value) VALUES ($1)', [value]);

  it('commits everything the callback wrote and returns its result', async () => {
    await createScratch();
    const result = await withTransaction(db.pool, async (client) => {
      await insert(client, 1);
      await insert(client, 2);
      return 'done';
    });
    expect(result).toBe('done');
    expect(await count()).toBe(2);
  });

  it('rolls everything back and rethrows the same error when the callback throws', async () => {
    await createScratch();
    const failure = new Error('boom');
    await expect(
      withTransaction(db.pool, async (client) => {
        await insert(client, 1);
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(await count()).toBe(0);
  });

  it('rolls back when a statement fails inside the transaction', async () => {
    await createScratch();
    await expect(
      withTransaction(db.pool, async (client) => {
        await insert(client, 1);
        await client.query('INSERT INTO scratch (value) VALUES (NULL)');
      }),
    ).rejects.toThrow();
    expect(await count()).toBe(0);
  });

  it('always releases the client, on success and on failure', async () => {
    await createScratch();
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await withTransaction(db.pool, async (client) => insert(client, attempt));
      await withTransaction(db.pool, async () => {
        throw new Error('boom');
      }).catch(() => undefined);
    }
    expect(db.pool.idleCount).toBe(db.pool.totalCount);
    expect(db.pool.waitingCount).toBe(0);
  });

  it('does not support nesting: an inner call takes its own connection and does not see uncommitted rows', async () => {
    await createScratch();
    await withTransaction(db.pool, async (outer) => {
      await insert(outer, 1);
      const seenInside = await withTransaction(db.pool, async (inner) => Number((await inner.query<{ n: string }>('SELECT count(*) AS n FROM scratch')).rows[0]!.n));
      expect(seenInside).toBe(0);
    });
    expect(await count()).toBe(1);
  });
});
