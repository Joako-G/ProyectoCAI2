import { describe, expect, it } from 'vitest';
import { receiptCounter } from '../../src/database/receipt-counter.js';
import { describeRepositoryContract, truncateAll, usePostgres } from '../helpers/postgres.js';

describe('PostgreSQL test helpers', () => {
  const db = usePostgres();

  it('migrates a schema of its own, not public', async () => {
    const current = (await db.pool.query<{ schema: string }>('SELECT current_schema() AS schema')).rows[0]!.schema;
    expect(current).toBe(db.schema);
    expect((await db.pool.query('SELECT 1 FROM schema_migrations')).rowCount).toBeGreaterThan(0);
  });

  it('empties the tables and resets the receipt counter, but keeps the migration log', async () => {
    await db.pool.query("INSERT INTO access_entries (member_id, result, method, checked_at, checked_by) VALUES ('m', 'green', 'dni', now(), 'u')");
    await receiptCounter.ensureAtLeast(db.pool, 9);
    await truncateAll(db.pool);
    expect((await db.pool.query('SELECT 1 FROM access_entries')).rowCount).toBe(0);
    expect((await db.pool.query('SELECT last_number FROM receipt_counter')).rows[0]).toEqual({ last_number: 0 });
    expect((await db.pool.query('SELECT 1 FROM schema_migrations')).rowCount).toBeGreaterThan(0);
  });

  it('starts every test from an empty schema', async () => {
    expect((await db.pool.query('SELECT 1 FROM access_entries')).rowCount).toBe(0);
  });
});

// The pattern later tasks follow: a contract function, run against the PostgreSQL implementation.
interface Notes {
  add(text: string): Promise<void>;
  all(): Promise<string[]>;
}
const notesContract = (repository: () => Notes) => {
  it('lists what was added, in order', async () => {
    await repository().add('a');
    await repository().add('b');
    expect(await repository().all()).toEqual(['a', 'b']);
  });
  it('starts empty for every test', async () => {
    expect(await repository().all()).toEqual([]);
  });
};

describeRepositoryContract(
  'contract pattern with access_entries as a stand-in store',
  (pool): Notes => ({
    add: async (text) => {
      await pool.query("INSERT INTO access_entries (member_id, result, method, checked_at, checked_by) VALUES ($1, 'green', 'dni', now(), 'u')", [text]);
    },
    all: async () => (await pool.query<{ member_id: string }>('SELECT member_id FROM access_entries ORDER BY checked_at, member_id')).rows.map((row) => row.member_id),
  }),
  notesContract,
);
