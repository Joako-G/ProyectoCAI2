import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/database/importer.js';
import { createMembersImporter } from '../../src/database/importers/members.importer.js';
import { createPgMemberRepository } from '../../src/modules/members/pg-member.repository.js';
import type { Member } from '../../src/modules/members/member.types.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'members-import-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const file = () => join(dir, 'members.json');
const write = (value: unknown) => writeFile(file(), JSON.stringify(value));
/** The record `members.json` holds for a member: the file predates migration 217, so it has one `category`. */
const legacy = ({ disciplineCategories: _byDiscipline, ...rest }: Member) => ({ ...rest, category: 'Mayor' });
const writeMembers = (...members: Member[]) => write(members.map(legacy));
const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [createMembersImporter(file())], options);
const stored = () => createPgMemberRepository(db.pool).list();

function member(overrides: Partial<Member> = {}): Member {
  return {
    id: 'm-1',
    memberNumber: '0001',
    firstName: 'Lucía',
    lastName: 'Ríos',
    dni: '30123456',
    birthDate: '1990-03-15',
    memberSince: '2015-02-01',
    whatsapp: '1155551234',
    disciplineIds: ['basket'],
    disciplineCategories: { basket: 'Mayor' },
    status: 'active',
    createdAt: '2026-10-05T15:00:00.000Z',
    updatedAt: '2026-10-05T15:00:00.000Z',
    ...overrides,
  };
}

describe('members importer', () => {
  it('has nothing to import when no file exists', async () => {
    expect(await run()).toEqual([{ store: 'members', read: 0, inserted: 0, skipped: 0 }]);
  });

  it('imports in file order keeping ids, numbers, optional fields and deactivations', async () => {
    const first = member({ email: 'a@b.c', guardian: { name: 'Ana', contact: '1' }, disciplinesChangedOn: '2026-10-05' });
    const second = member({ id: 'm-2', memberNumber: '0002', dni: '2', status: 'inactive', deactivation: { date: '2026-11-01', reason: 'Moved' } });
    await writeMembers(first, second);

    expect(await run()).toEqual([{ store: 'members', read: 2, inserted: 2, skipped: 0 }]);
    expect(await stored()).toEqual([first, second]);
  });

  it('carries the consent a member has in the file, and leaves a member without one without consent', async () => {
    const consent = { form: 'virtual' as const, textVersion: 'draft-2026-11', givenOn: '2026-10-05', recordedBy: 'user-1', recordedAt: '2026-10-05T15:00:00.000Z' };
    const consented = member({ consent });
    const bare = member({ id: 'm-2', memberNumber: '0002', dni: '2' });
    await writeMembers(consented, bare);

    await run();

    const [first, second] = await stored();
    expect(first!.consent).toEqual(consent);
    expect(second).not.toHaveProperty('consent');
  });

  it('refuses a file with a consent that is not well formed, writing nothing', async () => {
    await write([{ ...legacy(member()), consent: { form: 'oral', givenOn: '2026-10-05', recordedBy: 'u', recordedAt: '2026-10-05T15:00:00.000Z' } }]);

    await expect(run()).rejects.toThrow(/element 0/);
    expect(await stored()).toEqual([]);
  });

  it('reads a member stored before disciplines existed as having none', async () => {
    const { disciplineIds: _none, ...undisciplined } = legacy(member());
    await write([undisciplined]);

    await run();

    expect((await stored())[0]).toMatchObject({ disciplineIds: [], disciplineCategories: {} });
  });

  it('gives the single category of the file to each discipline of the member', async () => {
    await writeMembers(member({ disciplineIds: ['volley', 'basket'] }));

    await run();

    expect((await stored())[0]!.disciplineCategories).toEqual({ volley: 'Mayor', basket: 'Mayor' });
  });

  it('is idempotent and leaves a member already stored as it is', async () => {
    await writeMembers(member());
    await run();
    await writeMembers(member({ whatsapp: 'edited in the file' }));

    expect(await run()).toEqual([{ store: 'members', read: 1, inserted: 0, skipped: 1 }]);
    expect((await stored())[0]!.whatsapp).toBe('1155551234');
  });

  it('fails, writing nothing, when two different members share a DNI', async () => {
    await writeMembers(member(), member({ id: 'm-2', memberNumber: '0002' }));

    await expect(run()).rejects.toThrow(/members/);
    expect(await stored()).toEqual([]);
  });

  it('writes nothing on a dry run', async () => {
    await writeMembers(member());

    expect(await run({ dryRun: true })).toEqual([{ store: 'members', read: 1, inserted: 1, skipped: 0 }]);
    expect(await stored()).toEqual([]);
  });

  it.each([
    ['not an array', { id: 'm' }],
    ['a member without a DNI', [{ ...legacy(member()), dni: undefined }]],
    // Not "an unknown category": since migration 209 the categories are rows the secretaries manage, so the importer
    // takes any name a stored member holds, retired ones included. Only a missing or blank one is a broken record.
    ['a member without a category', [{ ...legacy(member()), category: undefined }]],
    ['a member with a blank category', [{ ...legacy(member()), category: '  ' }]],
    ['a birth date that is not a date', [legacy(member({ birthDate: 'tomorrow' }))]],
    ['disciplines that are not a list of text', [{ ...legacy(member()), disciplineIds: [1] }]],
  ])('refuses a file with %s, writing nothing', async (_name, content) => {
    await write(content);

    await expect(run()).rejects.toThrow();
    expect(await stored()).toEqual([]);
  });
});
