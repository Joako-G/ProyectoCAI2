import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/database/importer.js';
import { createExpensesImporter } from '../../src/database/importers/expenses.importer.js';
import { createPgExpenseRepository } from '../../src/modules/expenses/pg-expense.repository.js';
import type { Expense } from '../../src/modules/expenses/expense.types.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'expenses-import-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const file = () => join(dir, 'expenses.json');
const write = (value: unknown) => writeFile(file(), JSON.stringify(value));
const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [createExpensesImporter(file())], options);
const stored = () => createPgExpenseRepository(db.pool).list();

const expense = (overrides: Partial<Expense> = {}): Expense => ({
  id: 'e1',
  date: '2026-10-01',
  amount: 100,
  category: 'other',
  description: 'Algo',
  createdBy: 'u1',
  createdAt: '2026-10-01T15:00:00.000Z',
  ...overrides,
});

describe('expenses importer', () => {
  it('has nothing to import when no file exists', async () => {
    expect(await run()).toEqual([{ store: 'expenses', read: 0, inserted: 0, skipped: 0 }]);
  });

  it('imports in file order keeping ids, authors and creation times', async () => {
    const first = expense({ date: '2026-10-03' });
    const second = expense({ id: 'e2', date: '2026-09-01', category: 'salaries', amount: 50000, createdBy: 'u2', createdAt: '2026-09-01T12:30:00.000Z' });
    await write([first, second]);
    expect(await run()).toEqual([{ store: 'expenses', read: 2, inserted: 2, skipped: 0 }]);
    expect(await stored()).toEqual([first, second]);
  });

  it('is idempotent: a second run inserts nothing', async () => {
    await write([expense(), expense({ id: 'e2' })]);
    await run();
    expect(await run()).toEqual([{ store: 'expenses', read: 2, inserted: 0, skipped: 2 }]);
    expect(await stored()).toHaveLength(2);
  });

  it('writes nothing on a dry run', async () => {
    await write([expense()]);
    expect(await run({ dryRun: true })).toEqual([{ store: 'expenses', read: 1, inserted: 1, skipped: 0 }]);
    expect(await stored()).toEqual([]);
  });

  it.each([
    ['not an array', { id: 'e1' }],
    ['a row with a negative amount', [expense({ amount: -5 })]],
    ['a row with a fractional amount', [expense({ amount: 1.5 })]],
    ['a row with an unknown category', [expense({ category: 'food' as never })]],
    ['a row with a date that is not a calendar day', [expense({ date: '2026-02-30' })]],
    ['a row with a date in another format', [expense({ date: '01/10/2026' })]],
    ['a row with an unreadable creation time', [expense({ createdAt: 'yesterday' })]],
    ['a row without a description', [{ ...expense(), description: undefined }]],
  ])('refuses a file with %s, writing nothing', async (_name, value) => {
    await write(value);
    await expect(run()).rejects.toThrow(/expenses/);
    expect(await stored()).toEqual([]);
  });
});
