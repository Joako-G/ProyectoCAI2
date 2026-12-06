import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/database/importer.js';
import { createCashCountsImporter } from '../../src/database/importers/cashcounts.importer.js';
import { createPgCashCountRepository } from '../../src/modules/cashcount/pg-cashcount.repository.js';
import { cashCount } from '../cashcount/cashcount.contract.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cashcounts-import-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const file = () => join(dir, 'cashcounts.json');
const write = (value: unknown) => writeFile(file(), JSON.stringify(value));
const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [createCashCountsImporter(file())], options);
const stored = () => createPgCashCountRepository(db.pool).list();

describe('cash counts importer', () => {
  it('has nothing to import when no file exists', async () => {
    expect(await run()).toEqual([{ store: 'cash-counts', read: 0, inserted: 0, skipped: 0 }]);
  });

  it('imports in file order keeping ids, notes and the snapshot with trial class and rental concepts', async () => {
    const first = cashCount({ varianceNote: 'Vuelto', countedCash: 900, variance: -100 });
    const second = cashCount({ id: 'c2', businessDate: '2026-10-06', expected: { total: 7000, cash: 7000, byMethod: [{ method: 'cash', total: 7000 }], byConcept: [{ concept: 'trialClass', total: 3000 }, { concept: 'rental', total: 4000 }] } });
    await write([first, second]);
    expect(await run()).toEqual([{ store: 'cash-counts', read: 2, inserted: 2, skipped: 0 }]);
    expect(await stored()).toEqual([first, second]);
  });

  it('is idempotent: a second run inserts nothing', async () => {
    await write([cashCount(), cashCount({ id: 'c2', businessDate: '2026-10-06' })]);
    await run();
    expect(await run()).toEqual([{ store: 'cash-counts', read: 2, inserted: 0, skipped: 2 }]);
    expect(await stored()).toHaveLength(2);
  });

  it('fails, writing nothing, when two different closes share a date', async () => {
    await write([cashCount(), cashCount({ id: 'c2' })]);
    await expect(run()).rejects.toThrow(/cash-counts/);
    expect(await stored()).toEqual([]);
  });

  it('writes nothing on a dry run', async () => {
    await write([cashCount()]);
    expect(await run({ dryRun: true })).toEqual([{ store: 'cash-counts', read: 1, inserted: 1, skipped: 0 }]);
    expect(await stored()).toEqual([]);
  });

  it.each([
    ['not an array', { id: 'c1' }],
    ['a row without a snapshot', [{ ...cashCount(), expected: undefined }]],
    ['negative counted cash', [cashCount({ countedCash: -1 })]],
    ['an unknown income concept', [cashCount({ expected: { ...cashCount().expected, byConcept: [{ concept: 'bitcoin' as never, total: 1 }] } })]],
    ['a business date that is not a calendar day', [cashCount({ businessDate: '2026-02-30' })]],
  ])('refuses a file with %s, writing nothing', async (_name, value) => {
    await write(value);
    await expect(run()).rejects.toThrow(/cash-counts/);
    expect(await stored()).toEqual([]);
  });
});
