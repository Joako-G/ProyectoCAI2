import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/database/importer.js';
import { createDisciplinesImporter } from '../../src/database/importers/disciplines.importer.js';
import { createPgDisciplineRepository } from '../../src/modules/disciplines/pg-discipline.repository.js';
import type { Discipline } from '../../src/modules/disciplines/discipline.types.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'disciplines-import-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const file = () => join(dir, 'disciplines.json');
const write = (value: unknown) => writeFile(file(), JSON.stringify(value));
const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [createDisciplinesImporter(file())], options);
const stored = () => createPgDisciplineRepository(db.pool).list();

function discipline(overrides: Partial<Discipline> = {}): Discipline {
  return { id: 'a', name: 'Básquet', teachers: ['T', 'U'], leadTeacher: 'U', status: 'active', trialClassLimit: 2, ...overrides };
}

describe('disciplines importer', () => {
  it('has nothing to import when no file exists', async () => {
    expect(await run()).toEqual([{ store: 'disciplines', read: 0, inserted: 0, skipped: 0 }]);
  });

  it('imports in file order keeping every optional field', async () => {
    const first = discipline({ trialClassPrice: 3000, trialClassLimit: 5, leadTeacherId: 'user-1', createdAt: '2026-01-01T00:00:00.000Z' });
    const second = discipline({ id: 'b', name: 'Vóley', status: 'inactive', deactivatedAt: '2026-10-01' });
    await write([first, second]);

    expect(await run()).toEqual([{ store: 'disciplines', read: 2, inserted: 2, skipped: 0 }]);
    expect(await stored()).toEqual([first, second]);
  });

  it('stores a legacy record with a single teacherName as one lead teacher and the default trial class limit', async () => {
    await write([{ id: 'a', name: 'Básquet', teacherName: 'Marcos', status: 'active', createdAt: '2026-01-01' }]);

    await run();

    expect(await stored()).toEqual([
      { id: 'a', name: 'Básquet', teachers: ['Marcos'], leadTeacher: 'Marcos', status: 'active', createdAt: '2026-01-01', trialClassLimit: 2 },
    ]);
  });

  it('is idempotent and leaves a discipline already stored as it is', async () => {
    await write([discipline()]);
    await run();
    await write([discipline({ trialClassPrice: 999 })]);

    expect(await run()).toEqual([{ store: 'disciplines', read: 1, inserted: 0, skipped: 1 }]);
    expect(await stored()).toEqual([discipline()]);
  });

  it('fails, writing nothing, when two different disciplines share a name ignoring case and accents', async () => {
    await write([discipline(), discipline({ id: 'b', name: 'BASQUET' })]);

    await expect(run()).rejects.toThrow(/disciplines/);
    expect(await stored()).toEqual([]);
  });

  it('writes nothing on a dry run', async () => {
    await write([discipline()]);

    expect(await run({ dryRun: true })).toEqual([{ store: 'disciplines', read: 1, inserted: 1, skipped: 0 }]);
    expect(await stored()).toEqual([]);
  });

  it.each([
    ['not an array', { id: 'a' }],
    ['a non-object element', [1]],
    ['a missing field', [{ id: 'a', name: 'Básquet', status: 'active' }]],
    ['an unknown status', [{ ...discipline(), status: 'gone' }]],
    ['teachers that are not text', [{ ...discipline(), teachers: [1] }]],
    ['a lead teacher outside the teachers', [{ ...discipline(), leadTeacher: 'Z' }]],
    ['an empty list of teachers', [{ ...discipline(), teachers: [] }]],
    ['a decimal price', [{ ...discipline(), trialClassPrice: 1.5 }]],
    ['a text limit', [{ ...discipline(), trialClassLimit: '2' }]],
  ])('refuses a file with %s, writing nothing', async (_label, content) => {
    await write(content);

    await expect(run()).rejects.toThrow();
    expect(await stored()).toEqual([]);
  });
});
