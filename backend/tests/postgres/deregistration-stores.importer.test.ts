import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/database/importer.js';
import { createActivityPausesImporter } from '../../src/database/importers/activity-pauses.importer.js';
import { createDeregistrationsImporter } from '../../src/database/importers/deregistrations.importer.js';
import { createPgActivityPauseRepository } from '../../src/modules/payments/pg-activity-pause.repository.js';
import { createPgDeregistrationRepository } from '../../src/modules/payments/pg-deregistration.repository.js';
import { pause } from '../payments/activity-pause.contract.js';
import { record } from '../payments/deregistration.contract.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dereg-import-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('deregistrations importer', () => {
  const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [createDeregistrationsImporter(join(dir, 'deregistrations.json'))], options);
  const write = (value: unknown) => writeFile(join(dir, 'deregistrations.json'), JSON.stringify(value));
  const closed = record({ memberId: 'm-1', deregisteredOn: '2026-02-11', frozenThrough: '2026-02', closedOn: '2026-04-02' });
  const open = record({ memberId: 'm-1' });

  it('has nothing to import when the file does not exist', async () => {
    expect(await run()).toEqual([{ store: 'deregistrations', read: 0, inserted: 0, skipped: 0 }]);
  });

  it('imports closed and open records in file order', async () => {
    await write([closed, open, record({ memberId: 'm-2' })]);
    expect(await run()).toEqual([{ store: 'deregistrations', read: 3, inserted: 3, skipped: 0 }]);
    expect(await createPgDeregistrationRepository(db.pool).list()).toEqual([closed, open, record({ memberId: 'm-2' })]);
  });

  it('imports a record without closedOn as open', async () => {
    const { closedOn: _closedOn, ...withoutClosedOn } = open;
    await write([withoutClosedOn]);
    await run();
    expect(await createPgDeregistrationRepository(db.pool).list()).toEqual([open]);
  });

  it('is idempotent: a second run inserts nothing', async () => {
    await write([closed, open]);
    await run();
    expect(await run()).toEqual([{ store: 'deregistrations', read: 2, inserted: 0, skipped: 2 }]);
    expect(await createPgDeregistrationRepository(db.pool).list()).toHaveLength(2);
  });

  it('skips a second open record of one member instead of failing', async () => {
    await write([open, { ...open, deregisteredOn: '2026-09-11' }]);
    expect(await run()).toEqual([{ store: 'deregistrations', read: 2, inserted: 1, skipped: 1 }]);
  });

  it('refuses a file that is not a list of deregistration records, and writes nothing', async () => {
    await write({ not: 'an array' });
    await expect(run()).rejects.toThrow(/deregistrations.*Invalid deregistrations file/);
    await write([{ ...open, frozenThrough: '2026-13x' }]);
    await expect(run()).rejects.toThrow(/Invalid deregistrations file/);
    expect((await db.pool.query('SELECT 1 FROM deregistrations')).rowCount).toBe(0);
  });

  it('a dry run reports the counts and writes nothing', async () => {
    await write([closed, open]);
    expect(await run({ dryRun: true })).toEqual([{ store: 'deregistrations', read: 2, inserted: 2, skipped: 0 }]);
    expect((await db.pool.query('SELECT 1 FROM deregistrations')).rowCount).toBe(0);
  });
});

describe('activity pauses importer', () => {
  const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [createActivityPausesImporter(join(dir, 'activity-pauses.json'))], options);
  const write = (value: unknown) => writeFile(join(dir, 'activity-pauses.json'), JSON.stringify(value));

  it('has nothing to import when the file does not exist', async () => {
    expect(await run()).toEqual([{ store: 'activity-pauses', read: 0, inserted: 0, skipped: 0 }]);
  });

  it('imports every mark in file order', async () => {
    const marks = [pause(), pause({ id: 'b', period: '2026-11' }), pause({ id: 'c', memberId: 'm2' })];
    await write(marks);
    expect(await run()).toEqual([{ store: 'activity-pauses', read: 3, inserted: 3, skipped: 0 }]);
    expect(await createPgActivityPauseRepository(db.pool).list()).toEqual(marks);
  });

  it('is idempotent and skips a repeated mark of the same member, discipline and month', async () => {
    await write([pause(), pause({ id: 'dup' })]);
    expect(await run()).toEqual([{ store: 'activity-pauses', read: 2, inserted: 1, skipped: 1 }]);
    expect(await run()).toEqual([{ store: 'activity-pauses', read: 2, inserted: 0, skipped: 2 }]);
  });

  it('refuses a file that is not a list of marks, and writes nothing', async () => {
    await write([{ ...pause(), period: '2026-13' }]);
    await expect(run()).rejects.toThrow(/activity-pauses.*Invalid activity pauses file/);
    expect((await db.pool.query('SELECT 1 FROM activity_pauses')).rowCount).toBe(0);
  });

  it('a dry run reports the counts and writes nothing', async () => {
    await write([pause()]);
    expect(await run({ dryRun: true })).toEqual([{ store: 'activity-pauses', read: 1, inserted: 1, skipped: 0 }]);
    expect((await db.pool.query('SELECT 1 FROM activity_pauses')).rowCount).toBe(0);
  });
});
