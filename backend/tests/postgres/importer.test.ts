import { describe, expect, it } from 'vitest';
import { formatImportSummary, runImport, type StoreImporter } from '../../src/database/importer.js';
import { usePostgres } from '../helpers/postgres.js';

describe('runImport', () => {
  const db = usePostgres();
  const scratchRows = async () => {
    const exists = await db.pool.query("SELECT 1 FROM pg_tables WHERE schemaname = current_schema() AND tablename = 'imported'");
    return exists.rowCount ? Number((await db.pool.query<{ n: string }>('SELECT count(*) AS n FROM imported')).rows[0]!.n) : 0;
  };

  // A fake store: creates a table and inserts what it "read", skipping the values already there.
  const fakeImporter = (store: string, values: number[]): StoreImporter => ({
    store,
    async run({ client }) {
      await client.query('CREATE TABLE IF NOT EXISTS imported (value integer PRIMARY KEY)');
      let inserted = 0;
      for (const value of values) {
        const result = await client.query('INSERT INTO imported (value) VALUES ($1) ON CONFLICT DO NOTHING', [value]);
        inserted += result.rowCount ?? 0;
      }
      return { read: values.length, inserted, skipped: values.length - inserted };
    },
  });

  it('runs every importer in order and reports store, read, inserted and skipped', async () => {
    const reports = await runImport(db.pool, [fakeImporter('first', [1, 2, 3]), fakeImporter('second', [3, 4])]);
    expect(reports).toEqual([
      { store: 'first', read: 3, inserted: 3, skipped: 0 },
      { store: 'second', read: 2, inserted: 1, skipped: 1 },
    ]);
    expect(await scratchRows()).toBe(4);
  });

  it('is idempotent: a second run inserts nothing', async () => {
    await runImport(db.pool, [fakeImporter('first', [1, 2])]);
    const again = await runImport(db.pool, [fakeImporter('first', [1, 2])]);
    expect(again).toEqual([{ store: 'first', read: 2, inserted: 0, skipped: 2 }]);
  });

  it('runs everything in one transaction: a failing importer undoes the earlier ones', async () => {
    const failing: StoreImporter = {
      store: 'broken',
      async run() {
        throw new Error('bad file');
      },
    };
    await expect(runImport(db.pool, [fakeImporter('first', [1, 2]), failing])).rejects.toThrow(/broken.*bad file/);
    expect(await scratchRows()).toBe(0);
  });

  it('a dry run reports the counts and writes nothing', async () => {
    const reports = await runImport(db.pool, [fakeImporter('first', [1, 2])], { dryRun: true });
    expect(reports).toEqual([{ store: 'first', read: 2, inserted: 2, skipped: 0 }]);
    expect(await scratchRows()).toBe(0);
  });

  it('with no importers it reports nothing', async () => {
    expect(await runImport(db.pool, [])).toEqual([]);
  });
});

describe('formatImportSummary', () => {
  it('prints one line per store and says when a dry run wrote nothing', () => {
    const text = formatImportSummary([{ store: 'payments', read: 10, inserted: 8, skipped: 2 }], true);
    expect(text).toContain('payments');
    expect(text).toContain('read 10');
    expect(text).toContain('inserted 8');
    expect(text).toContain('skipped 2');
    expect(text).toMatch(/dry run/i);
  });

  it('says there is nothing to import when the list is empty', () => {
    expect(formatImportSummary([], false)).toMatch(/no stores/i);
  });
});
