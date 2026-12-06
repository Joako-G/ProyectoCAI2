import { describe, expect, it } from 'vitest';
import { createPgMembershipRepository } from '../../src/modules/memberships/pg-membership.repository.js';
import type { Membership } from '../../src/modules/memberships/membership.types.js';
import { usePostgres } from '../helpers/postgres.js';

function buildMembership(overrides: Partial<Membership> = {}): Membership {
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

describe('PostgreSQL membership repository', () => {
  const db = usePostgres();
  const repository = () => createPgMembershipRepository(db.pool);

  it('lists nothing when no membership was saved', async () => {
    expect(await repository().list()).toEqual([]);
  });

  it('persists what a mutation returns, returns its result and reads it back unchanged', async () => {
    const active = buildMembership();
    const ended = buildMembership({ id: 'b', disciplineId: 'e', status: 'ended', endDate: '2026-06-30', endReason: 'Discipline removed from member' });

    const result = await repository().mutate((memberships) => ({ memberships: [...memberships, active, ended], result: 'ok' }));

    expect(result).toBe('ok');
    expect(await repository().list()).toEqual([active, ended]);
  });

  it('ends a membership in place, keeping its order, and writes nothing when the change throws', async () => {
    await repository().mutate(() => ({ memberships: [buildMembership(), buildMembership({ id: 'b', disciplineId: 'e' })], result: null }));

    await expect(
      repository().mutate(() => {
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    await repository().mutate((memberships) => ({
      memberships: memberships.map((membership) =>
        membership.id === 'a' ? { ...membership, status: 'ended' as const, endDate: '2026-02-01', updatedAt: '2026-02-01T00:00:00.000Z' } : membership,
      ),
      result: null,
    }));

    const listed = await repository().list();
    expect(listed.map((membership) => [membership.id, membership.status])).toEqual([['a', 'ended'], ['b', 'active']]);
    expect(listed[0]!.endDate).toBe('2026-02-01');
  });

  it('opens one membership when two syncs of the same discipline run together', async () => {
    const open = (id: string) =>
      repository().mutate((memberships) => {
        if (memberships.some((membership) => membership.memberId === 'm' && membership.disciplineId === 'd' && membership.status === 'active')) {
          return { memberships, result: 'already open' };
        }
        return { memberships: [...memberships, buildMembership({ id })], result: 'opened' };
      });

    const results = await Promise.all([open('a'), open('b'), open('c')]);

    expect(results.filter((result) => result === 'opened')).toHaveLength(1);
    expect(await repository().list()).toHaveLength(1);
  });

  describe('the table', () => {
    it('refuses a second active membership of a member in a discipline, but allows ended ones', async () => {
      const save = (memberships: Membership[]) => repository().mutate(() => ({ memberships, result: null }));
      const ended = (id: string) => buildMembership({ id, status: 'ended', endDate: '2026-02-01' });

      await expect(save([buildMembership(), buildMembership({ id: 'b' })])).rejects.toThrow(/memberships_one_active/);
      await expect(save([ended('a'), ended('b'), buildMembership({ id: 'c' })])).resolves.toBeNull();
    });

    it('refuses an ended membership without an end date and an unknown status', async () => {
      const save = (membership: Membership) => repository().mutate(() => ({ memberships: [membership], result: null }));

      await expect(save(buildMembership({ status: 'ended' }))).rejects.toThrow();
      await expect(save(buildMembership({ status: 'gone' as never }))).rejects.toThrow();
    });
  });
});
