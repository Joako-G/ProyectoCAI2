import { describe, expect, it } from 'vitest';
import { createPgMemberRepository } from '../../src/modules/members/pg-member.repository.js';
import type { Member } from '../../src/modules/members/member.types.js';
import { usePostgres } from '../helpers/postgres.js';

function buildMember(overrides: Partial<Member> = {}): Member {
  return {
    id: 'm-1',
    memberNumber: '0001',
    firstName: 'Lucía',
    lastName: 'Ríos',
    dni: '30123456',
    birthDate: '1990-03-15',
    memberSince: '2015-02-01',
    whatsapp: '1155551234',
    disciplineIds: ['basket', 'volley'],
    disciplineCategories: {},
    status: 'active',
    createdAt: '2026-10-05T15:00:00.000Z',
    updatedAt: '2026-10-05T15:00:00.000Z',
    ...overrides,
  };
}

describe('PostgreSQL member repository', () => {
  const db = usePostgres();
  const repository = () => createPgMemberRepository(db.pool);

  it('lists nothing when no member was saved', async () => {
    expect(await repository().list()).toEqual([]);
  });

  it('persists the members a mutation returns, returns its result, and reads them back unchanged', async () => {
    const full = buildMember({
      email: 'lucia@example.com',
      guardian: { name: 'Ana Ríos', contact: '1155552222' },
      disciplinesChangedOn: '2026-10-05',
    });
    const inactive = buildMember({
      id: 'm-2',
      memberNumber: '0002',
      dni: '40111222',
      status: 'inactive',
      deactivation: { date: '2026-11-01', reason: 'Moved away' },
      disciplineIds: [],
    });

    const result = await repository().mutate((members) => ({ members: [...members, full, inactive], result: 'done' }));

    expect(result).toBe('done');
    expect(await repository().list()).toEqual([full, inactive]);
  });

  it('keeps the order members were created in, and the order of their disciplines', async () => {
    await repository().mutate(() => ({
      members: [
        buildMember({ id: 'b', memberNumber: '0002', dni: '2', disciplineIds: ['z', 'a'] }),
        buildMember({ id: 'a', memberNumber: '0001', dni: '1' }),
      ],
      result: null,
    }));

    const listed = await repository().list();
    expect(listed.map((member) => member.id)).toEqual(['b', 'a']);
    expect(listed[0]!.disciplineIds).toEqual(['z', 'a']);
  });

  it('writes only what changed: an edited member keeps its place and a removed one disappears', async () => {
    await repository().mutate(() => ({
      members: [buildMember(), buildMember({ id: 'm-2', memberNumber: '0002', dni: '2' }), buildMember({ id: 'm-3', memberNumber: '0003', dni: '3' })],
      result: null,
    }));

    await repository().mutate((members) => ({
      members: [{ ...members[0]!, whatsapp: '1100000000' }, members[2]!],
      result: null,
    }));

    const listed = await repository().list();
    expect(listed.map((member) => member.id)).toEqual(['m-1', 'm-3']);
    expect(listed[0]!.whatsapp).toBe('1100000000');
  });

  it('drops an email, guardian or deactivation that the change leaves out', async () => {
    await repository().mutate(() => ({
      members: [buildMember({ email: 'a@b.c', guardian: { name: 'G', contact: '1' }, status: 'inactive', deactivation: { date: '2026-11-01', reason: 'r' } })],
      result: null,
    }));

    await repository().mutate((members) => {
      const { email: _email, guardian: _guardian, deactivation: _deactivation, ...rest } = members[0]!;
      return { members: [{ ...rest, status: 'active' as const }], result: null };
    });

    const [member] = await repository().list();
    expect(member).not.toHaveProperty('email');
    expect(member).not.toHaveProperty('guardian');
    expect(member).not.toHaveProperty('deactivation');
  });

  it('writes nothing when the mutation throws', async () => {
    await repository().mutate(() => ({ members: [buildMember()], result: null }));

    await expect(
      repository().mutate((members) => {
        void members;
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    expect((await repository().list()).map((member) => member.id)).toEqual(['m-1']);
  });

  it('rolls back the whole mutation when one row breaks a constraint', async () => {
    await repository().mutate(() => ({ members: [buildMember()], result: null }));

    await expect(
      repository().mutate((members) => ({
        members: [{ ...members[0]!, whatsapp: 'changed' }, buildMember({ id: 'm-2', memberNumber: '0002' })],
        result: null,
      })),
    ).rejects.toThrow(/dni/i);

    const [member] = await repository().list();
    expect(member!.whatsapp).toBe('1155551234');
  });

  it('gives two members at once different results, never the same DNI twice', async () => {
    const create = (id: string) =>
      repository().mutate((members) => {
        if (members.some((member) => member.dni === '30123456')) throw new Error('already exists');
        return { members: [...members, buildMember({ id, memberNumber: id })], result: id };
      });

    const outcomes = await Promise.allSettled([create('a'), create('b'), create('c')]);

    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(await repository().list()).toHaveLength(1);
  });

  it('reads a member that has no disciplines as an empty list', async () => {
    await db.pool.query(
      `INSERT INTO members (id, member_number, first_name, last_name, dni, birth_date, member_since, whatsapp, status, created_at, updated_at)
       VALUES ('x', '0001', 'A', 'B', '1', '2000-01-01', '2020-01-01', '1', 'active', now(), now())`,
    );

    expect((await repository().list())[0]!.disciplineIds).toEqual([]);
  });

  it('persists a virtual and a paper consent and reads them back unchanged; a member without one has none', async () => {
    const virtual = buildMember({
      consent: { form: 'virtual', textVersion: 'draft-2026-11', givenOn: '2026-10-05', recordedBy: 'user-1', recordedAt: '2026-10-05T15:00:00.000Z' },
    });
    const paper = buildMember({
      id: 'm-2',
      memberNumber: '0002',
      dni: '2',
      consent: { form: 'paper', givenOn: '2026-09-20', recordedBy: 'user-1', recordedAt: '2026-10-05T15:00:00.000Z' },
    });
    const none = buildMember({ id: 'm-3', memberNumber: '0003', dni: '3' });

    await repository().mutate(() => ({ members: [virtual, paper, none], result: null }));

    const listed = await repository().list();
    expect(listed).toEqual([virtual, paper, none]);
    expect(listed[1]!.consent).not.toHaveProperty('textVersion');
    expect(listed[2]).not.toHaveProperty('consent');
  });

  it('adds a consent to a stored member without touching the others', async () => {
    await repository().mutate(() => ({ members: [buildMember(), buildMember({ id: 'm-2', memberNumber: '0002', dni: '2' })], result: null }));
    const consent = { form: 'paper' as const, givenOn: '2026-09-20', recordedBy: 'user-1', recordedAt: '2026-10-05T15:00:00.000Z' };

    await repository().mutate((members) => ({ members: [{ ...members[0]!, consent }, members[1]!], result: null }));

    const listed = await repository().list();
    expect(listed[0]!.consent).toEqual(consent);
    expect(listed[1]).not.toHaveProperty('consent');
  });

  describe('the consent columns', () => {
    const insertWithConsent = (columns: string, values: unknown[]) =>
      db.pool.query(
        `INSERT INTO members (id, member_number, first_name, last_name, dni, birth_date, member_since, whatsapp, status, created_at, updated_at, ${columns})
         VALUES ('a', '0001', 'A', 'B', '1', '2000-01-01', '2020-01-01', '1', 'active', now(), now(), ${values.map((_v, i) => `$${i + 1}`).join(', ')})`,
        values,
      );

    it.each([
      ['a virtual consent without a text version', 'consent_form, consent_given_on, consent_recorded_by, consent_recorded_at', ['virtual', '2026-10-05', 'u', '2026-10-05T15:00:00Z']],
      ['a paper consent with a text version', 'consent_form, consent_text_version, consent_given_on, consent_recorded_by, consent_recorded_at', ['paper', 'v1', '2026-10-05', 'u', '2026-10-05T15:00:00Z']],
      ['a consent form the club does not use', 'consent_form, consent_given_on, consent_recorded_by, consent_recorded_at', ['oral', '2026-10-05', 'u', '2026-10-05T15:00:00Z']],
      ['a consent without the date', 'consent_form, consent_recorded_by, consent_recorded_at', ['paper', 'u', '2026-10-05T15:00:00Z']],
      ['a consent date without a form', 'consent_given_on', ['2026-10-05']],
    ])('refuses %s', async (_name, columns, values) => {
      await expect(insertWithConsent(columns, values)).rejects.toThrow();
    });
  });

  describe('the table', () => {
    const insert = (id: string, number: string, dni: string, categories = '{}') =>
      db.pool.query(
        `INSERT INTO members (id, member_number, first_name, last_name, dni, birth_date, member_since, whatsapp, status, created_at, updated_at, discipline_categories)
         VALUES ($1, $2, 'A', 'B', $3, '2000-01-01', '2020-01-01', '1', 'active', now(), now(), $4::jsonb)`,
        [id, number, dni, categories],
      );

    it('refuses a second member with the same DNI or the same member number', async () => {
      await insert('a', '0001', '1');
      await expect(insert('b', '0002', '1')).rejects.toThrow();
      await expect(insert('c', '0001', '2')).rejects.toThrow();
    });

    it('refuses categories that are not an object by discipline', async () => {
      await expect(insert('a', '0001', '1', '["U13"]')).rejects.toThrow();
    });
  });

  // Any name is accepted: a member keeps a retired one, and a NEW assignment is checked by the service, not the table.
  it('keeps the category of each discipline, in the order of the disciplines', async () => {
    const member = buildMember({ disciplineIds: ['volleyball', 'b'], disciplineCategories: { volleyball: 'Sub 14', b: 'Categoria Retirada' } });
    await repository().mutate(() => ({ members: [member, buildMember({ id: 'm-2', memberNumber: '0002', dni: '2' })], result: null }));

    const [stored, without] = await repository().list();
    expect(stored).toEqual(member);
    // jsonb hands the shorter key back first; the audit log compares the text, so the order must be the member's.
    expect(Object.keys(stored!.disciplineCategories)).toEqual(['volleyball', 'b']);
    expect(without!.disciplineCategories).toEqual({});
  });
});
