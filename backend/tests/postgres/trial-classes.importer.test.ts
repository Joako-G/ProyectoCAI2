import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/database/importer.js';
import { createTrialClassesImporter } from '../../src/database/importers/trial-classes.importer.js';
import { createPgTrialClassRepository } from '../../src/modules/trialclasses/pg-trial-class.repository.js';
import { trialClass } from '../trialclasses/trial-class.contract.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'trial-import-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const counter = async () => (await db.pool.query<{ last_number: number }>('SELECT last_number FROM receipt_counter')).rows[0]!.last_number;
const file = () => join(dir, 'trial-classes.json');
const write = (value: unknown) => writeFile(file(), JSON.stringify(value));
const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [createTrialClassesImporter(file())], options);
const stored = () => createPgTrialClassRepository(db.pool).list();

describe('trial classes importer', () => {
  const annulment = { reason: 'Mistake', by: 'user-head', at: '2026-10-06T10:00:00.000Z' };

  it('has nothing to import when no file exists', async () => {
    expect(await run()).toEqual([{ store: 'trial-classes', read: 0, inserted: 0, skipped: 0 }]);
    expect(await counter()).toBe(0);
  });

  it('imports in file order keeping receipt numbers, request ids, a null teacher and annulments', async () => {
    const first = trialClass({ id: 'a', receiptNumber: 4, annulment });
    const second = trialClass({ id: 'b', receiptNumber: 9, requestId: 'request-0002', teacherId: null });
    await write([first, second]);
    expect(await run()).toEqual([{ store: 'trial-classes', read: 2, inserted: 2, skipped: 0 }]);
    expect(await stored()).toEqual([first, second]);
  });

  it('raises the shared counter to the highest receipt number, and never lowers it', async () => {
    await write([trialClass({ receiptNumber: 4 }), trialClass({ id: 'b', receiptNumber: 11, requestId: 'request-0002' })]);
    await run();
    expect(await counter()).toBe(11);
    await db.pool.query('UPDATE receipt_counter SET last_number = 50');
    await run();
    expect(await counter()).toBe(50);
  });

  it('is idempotent: a second run inserts nothing', async () => {
    await write([trialClass(), trialClass({ id: 'b', receiptNumber: 2, requestId: 'request-0002' })]);
    await run();
    expect(await run()).toEqual([{ store: 'trial-classes', read: 2, inserted: 0, skipped: 2 }]);
    expect(await stored()).toHaveLength(2);
  });

  it('fails, writing nothing, when two different trial classes share a receipt number', async () => {
    await write([trialClass(), trialClass({ id: 'b', requestId: 'request-0002' })]);
    await expect(run()).rejects.toThrow(/trial-classes/);
    expect(await stored()).toEqual([]);
  });

  it.each([
    ['not an array', { id: 't1' }],
    ['a DNI with dots', [trialClass({ dni: '30.123.456' })]],
    ['a row without a request id', [{ ...trialClass(), requestId: undefined }]],
    ['a receipt number of zero', [trialClass({ receiptNumber: 0 })]],
    ['a fractional amount', [trialClass({ amount: 10.5 })]],
    ['an unknown method', [{ ...trialClass(), method: 'bitcoin' }]],
    ['a date that is not a calendar day', [trialClass({ date: '2026-02-30' })]],
    ['a teacher id that is not text or null', [{ ...trialClass(), teacherId: 7 }]],
    ['a half-written annulment', [{ ...trialClass(), annulment: { reason: 'x' } }]],
  ])('refuses a file with %s, writing nothing', async (_name, content) => {
    await write(content);
    await expect(run()).rejects.toThrow(/Invalid trial classes file/);
    expect(await stored()).toEqual([]);
  });

  it('writes nothing in a dry run but reports the counts', async () => {
    await write([trialClass()]);
    expect(await run({ dryRun: true })).toEqual([{ store: 'trial-classes', read: 1, inserted: 1, skipped: 0 }]);
    expect(await stored()).toEqual([]);
    expect(await counter()).toBe(0);
  });
});
