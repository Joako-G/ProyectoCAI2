import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/database/importer.js';
import { createStandingsImporter } from '../../src/database/importers/standings.importer.js';
import { createPgStandingRepository } from '../../src/modules/standings/pg-standing.repository.js';
import { change, snapshot, stored } from '../standings/standing.contract.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'standings-import-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const file = () => join(dir, 'standings.json');
const write = (value: unknown) => writeFile(file(), JSON.stringify(value));
const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [createStandingsImporter(file())], options);
const read = () => createPgStandingRepository(db.pool).read();
const EMPTY = { evaluatedAt: null, members: {}, history: [] };

describe('standings importer', () => {
  const data = snapshot({
    members: { m1: stored(), m2: stored({ standing: 'up_to_date', since: '2026-11-02', dueMonths: 0, lastPaymentOn: null }) },
    history: [
      change(),
      change({ memberId: 'm2', to: 'up_to_date', on: '2026-11-02', recordedAt: '2026-11-02T15:00:00.000Z' }),
      change({ from: 'debtor', to: 'deregistered', on: '2026-11-20', recordedAt: '2026-11-20T15:00:00.000Z' }),
    ],
  });

  it('has nothing to import when no file exists: the first run regenerates the snapshot', async () => {
    expect(await run()).toEqual([{ store: 'standings', read: 0, inserted: 0, skipped: 0 }]);
    expect(await read()).toEqual(EMPTY);
  });

  it('imports the snapshot and keeps the whole history in file order', async () => {
    await write(data);
    expect(await run()).toEqual([{ store: 'standings', read: 5, inserted: 5, skipped: 0 }]);
    expect(await read()).toEqual(data);
  });

  it('is idempotent: a second run inserts nothing and adds no history twice', async () => {
    await write(data);
    await run();
    expect(await run()).toEqual([{ store: 'standings', read: 5, inserted: 0, skipped: 5 }]);
    expect(await read()).toEqual(data);
  });

  it('never replaces a standing the database already holds, nor moves the evaluation instant back', async () => {
    const repository = createPgStandingRepository(db.pool);
    await repository.apply(() => snapshot({ evaluatedAt: '2026-12-01T15:00:00.000Z', members: { m1: stored({ standing: 'deregistered' }) }, history: [] }));
    await write(data);
    await run();
    const after = await read();
    expect(after.members.m1!.standing).toBe('deregistered');
    expect(after.evaluatedAt).toBe('2026-12-01T15:00:00.000Z');
  });

  it('writes nothing on a dry run', async () => {
    await write(data);
    expect(await run({ dryRun: true })).toEqual([{ store: 'standings', read: 5, inserted: 5, skipped: 0 }]);
    expect(await read()).toEqual(EMPTY);
  });

  it.each([
    ['not the shape', { not: 'the shape' }],
    ['an unknown standing', snapshot({ members: { m1: { ...stored(), standing: 'late' as never } } })],
    ['a history entry with an unknown standing', snapshot({ history: [change({ to: 'late' as never })] })],
    ['an evaluation instant that is not an instant', snapshot({ evaluatedAt: 'yesterday' })],
  ])('refuses a file with %s, writing nothing', async (_name, value) => {
    await write(value);
    await expect(run()).rejects.toThrow(/standings/);
    expect(await read()).toEqual(EMPTY);
  });
});
