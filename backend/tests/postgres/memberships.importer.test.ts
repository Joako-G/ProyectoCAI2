import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/database/importer.js';
import { createMembershipsImporter } from '../../src/database/importers/memberships.importer.js';
import { createPgMembershipRepository } from '../../src/modules/memberships/pg-membership.repository.js';
import type { Membership } from '../../src/modules/memberships/membership.types.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'memberships-import-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const file = () => join(dir, 'memberships.json');
const write = (value: unknown) => writeFile(file(), JSON.stringify(value));
const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [createMembershipsImporter(file())], options);
const stored = () => createPgMembershipRepository(db.pool).list();

function membership(overrides: Partial<Membership> = {}): Membership {
  return {
    id: 'a',
    memberId: 'm',
    disciplineId: 'd',
    startDate: '2026-01-01',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('memberships importer', () => {
  it('has nothing to import when no file exists', async () => {
    expect(await run()).toEqual([{ store: 'memberships', read: 0, inserted: 0, skipped: 0 }]);
  });

  it('imports the whole history in file order, ended memberships included', async () => {
    const ended = membership({ id: 'a', status: 'ended', endDate: '2026-03-01', endReason: 'Discipline removed from member' });
    const active = membership({ id: 'b' });
    await write([ended, active]);

    expect(await run()).toEqual([{ store: 'memberships', read: 2, inserted: 2, skipped: 0 }]);
    expect(await stored()).toEqual([ended, active]);
  });

  it('is idempotent', async () => {
    await write([membership(), membership({ id: 'b', disciplineId: 'e' })]);
    await run();

    expect(await run()).toEqual([{ store: 'memberships', read: 2, inserted: 0, skipped: 2 }]);
    expect(await stored()).toHaveLength(2);
  });

  it('fails, writing nothing, when a member has two active memberships in one discipline', async () => {
    await write([membership(), membership({ id: 'b' })]);

    await expect(run()).rejects.toThrow(/memberships/);
    expect(await stored()).toEqual([]);
  });

  it('writes nothing on a dry run', async () => {
    await write([membership()]);

    expect(await run({ dryRun: true })).toEqual([{ store: 'memberships', read: 1, inserted: 1, skipped: 0 }]);
    expect(await stored()).toEqual([]);
  });

  it.each([
    ['not an array', { id: 'a' }],
    ['a null element', [null]],
    ['a missing field', [{ id: 'a', memberId: 'm', status: 'active' }]],
    ['an unknown status', [{ ...membership(), status: 'gone' }]],
    ['an ended record without an end date', [{ ...membership(), status: 'ended' }]],
  ])('refuses a file with %s, writing nothing', async (_label, content) => {
    await write(content);

    await expect(run()).rejects.toThrow();
    expect(await stored()).toEqual([]);
  });
});
