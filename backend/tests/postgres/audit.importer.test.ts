import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/database/importer.js';
import { createAuditImporter } from '../../src/database/importers/audit.importer.js';
import { createPgAuditRepository } from '../../src/modules/audit/pg-audit.repository.js';
import { usePostgres } from '../helpers/postgres.js';
import { auditEntry } from '../audit/helpers.js';

const db = usePostgres();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'audit-import-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const file = () => join(dir, 'audit.json');
const write = (value: unknown) => writeFile(file(), JSON.stringify(value));
const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [createAuditImporter(file())], options);
const stored = () => createPgAuditRepository(db.pool).list();

describe('audit importer', () => {
  it('has nothing to import when no file exists', async () => {
    expect(await run()).toEqual([{ store: 'audit', read: 0, inserted: 0, skipped: 0 }]);
  });

  it('imports in file order keeping ids, instants, actors and changed fields', async () => {
    const first = auditEntry({ at: '2026-11-02T10:00:00.000Z' });
    const second = auditEntry({ id: 'e2', at: '2026-11-01T08:00:00.000Z', action: 'update', changedFields: ['category'], actor: { id: 'user-secretary', name: 'Luis Pérez', role: 'secretary' } });
    await write([first, second]);
    expect(await run()).toEqual([{ store: 'audit', read: 2, inserted: 2, skipped: 0 }]);
    expect(await stored()).toEqual([first, second]);
  });

  it('is idempotent: a second run inserts nothing', async () => {
    await write([auditEntry(), auditEntry({ id: 'e2' })]);
    await run();
    expect(await run()).toEqual([{ store: 'audit', read: 2, inserted: 0, skipped: 2 }]);
    expect(await stored()).toHaveLength(2);
  });

  it('writes nothing on a dry run', async () => {
    await write([auditEntry()]);
    expect(await run({ dryRun: true })).toEqual([{ store: 'audit', read: 1, inserted: 1, skipped: 0 }]);
    expect(await stored()).toEqual([]);
  });

  it.each([
    ['not an array', { id: 'e1' }],
    ['an entry with a missing field', [{ id: 'e1' }]],
    ['an unknown action', [auditEntry({ action: 'explode' as never })]],
    ['an unknown entity type', [auditEntry({ entityType: 'spaceship' as never })]],
    ['changed fields that are not text', [auditEntry({ changedFields: [1] as never })]],
    ['an unreadable instant', [auditEntry({ at: 'yesterday' })]],
  ])('refuses a file with %s, writing nothing', async (_name, value) => {
    await write(value);
    await expect(run()).rejects.toThrow(/audit/);
    expect(await stored()).toEqual([]);
  });
});
