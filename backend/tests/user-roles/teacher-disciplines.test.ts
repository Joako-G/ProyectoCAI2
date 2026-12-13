import { describe, expect, it, vi } from 'vitest';
import type { DisciplineIdLookup } from '../../src/modules/users/discipline-lookup.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import type { UserRepository } from '../../src/modules/users/user.repository.js';
import { createUserService } from '../../src/modules/users/user.service.js';
import { validUserUpdate } from '../../src/modules/users/user.validation.js';
import { createTestUsers, emailFor, TEST_PASSWORD } from '../authorization/helpers.js';
import { noAudit } from '../audit/helpers.js';

const known = ['d-basket', 'd-volley'];

async function setup(roles: string[] = ['head_secretary', 'teacher', 'secretary']) {
  const { repository } = await createTestUsers(roles);
  const service = createUserService(repository, { audit: noAudit, disciplineLookup: { findByIds: async (ids) => ids.filter((id) => known.includes(id)).map((id) => ({ id })) } });
  return { repository, service };
}

const base = { name: 'Nuevo Docente', email: 'docente@club.test', password: 'ValidPass123!' };

describe('teacher disciplines on users', () => {
  it('stores and returns the assigned disciplines of a new teacher, without duplicates', async () => {
    const { service, repository } = await setup();
    const result = await service.create({ ...base, role: 'teacher', disciplineIds: ['d-basket', 'd-basket', 'd-volley'] }, 'user-test');
    expect(result).toMatchObject({ ok: true, user: { role: 'teacher', disciplineIds: ['d-basket', 'd-volley'] } });
    expect((await repository.findByEmail(base.email))?.disciplineIds).toEqual(['d-basket', 'd-volley']);
  });

  it('gives a new teacher without the field an empty list, and other roles no field at all', async () => {
    const { service } = await setup();
    expect(await service.create({ ...base, role: 'teacher' }, 'user-test')).toMatchObject({ ok: true, user: { disciplineIds: [] } });
    const secretary = await service.create({ ...base, email: 'sec@club.test', role: 'secretary', disciplineIds: ['d-basket'] }, 'user-test');
    expect(secretary.ok && 'disciplineIds' in secretary.user).toBe(false);
  });

  it('rejects unknown ids and malformed values', async () => {
    const { service } = await setup();
    for (const disciplineIds of [['missing'], ['d-basket', 'missing'], 'd-basket', [1], [''], null]) {
      expect(await service.create({ ...base, role: 'teacher', disciplineIds }, 'user-test')).toEqual({ ok: false, failure: 'invalid' });
    }
    expect(validUserUpdate({ disciplineIds: 'd-basket' })).toBe(false);
    expect(validUserUpdate({ disciplineIds: ['d-basket'] })).toBe(true);
  });

  it('updates the assignment of a teacher and keeps existing teachers without the field valid', async () => {
    const { service, repository } = await setup();
    // A teacher stored without disciplines has an empty list (the file store left the field out; both mean none).
    expect((await repository.findById('user-teacher'))?.disciplineIds).toEqual([]);
    expect(await service.update('user-teacher', { name: 'Docente Renombrado' }, 'user-test')).toMatchObject({ ok: true, user: { disciplineIds: [] } });
    expect(await service.update('user-teacher', { disciplineIds: ['d-volley'] }, 'user-test')).toMatchObject({ ok: true, user: { disciplineIds: ['d-volley'] } });
    expect(await service.update('user-teacher', { disciplineIds: ['missing'] }, 'user-test')).toEqual({ ok: false, failure: 'invalid' });
    expect(await service.update('user-teacher', { name: 'Otro Nombre' }, 'user-test')).toMatchObject({ ok: true, user: { disciplineIds: ['d-volley'] } });
  });

  it('clears the assignment when a teacher becomes another role and ignores it for other roles', async () => {
    const { service, repository } = await setup();
    await service.update('user-teacher', { disciplineIds: ['d-basket'] }, 'user-test');
    const demoted = await service.update('user-teacher', { role: 'secretary' }, 'user-test');
    expect(demoted.ok && 'disciplineIds' in demoted.user).toBe(false);
    expect(await repository.findById('user-teacher')).not.toHaveProperty('disciplineIds');
    const ignored = await service.update('user-secretary', { disciplineIds: ['d-basket'] }, 'user-test');
    expect(ignored.ok && 'disciplineIds' in ignored.user).toBe(false);
  });

  it('rejects any assignment when no discipline lookup is available', async () => {
    const { repository } = await createTestUsers(['head_secretary', 'teacher']);
    const service = createUserService(repository, { audit: noAudit });
    expect(await service.update('user-teacher', { disciplineIds: ['d-basket'] }, 'user-test')).toEqual({ ok: false, failure: 'invalid' });
    expect(await service.update('user-teacher', { disciplineIds: [] }, 'user-test')).toMatchObject({ ok: true });
  });

  it('exposes the assignment on the signed-in teacher only', async () => {
    const { service, repository } = await setup();
    await service.update('user-teacher', { disciplineIds: ['d-basket'] }, 'user-test');
    const auth = createAuthService(repository);
    expect(await auth.login({ email: emailFor('teacher'), password: TEST_PASSWORD })).toMatchObject({ disciplineIds: ['d-basket'] });
    expect(await auth.login({ email: emailFor('secretary'), password: TEST_PASSWORD })).not.toHaveProperty('disciplineIds');
  });
});

describe('stored disciplines on update', () => {
  async function withStale(lookup?: DisciplineIdLookup | null) {
    const { repository } = await createTestUsers(['head_secretary', 'teacher', 'secretary']);
    await repository.update('user-teacher', (user) => ({ ok: true, user: { ...user, disciplineIds: ['d-basket', 'removed'] } }));
    const findByIds = vi.fn(async (ids: readonly string[]) => ids.filter((id) => known.includes(id)).map((id) => ({ id })));
    const disciplineLookup = lookup === null ? undefined : lookup ?? { findByIds };
    return { repository, findByIds, service: createUserService(repository, { audit: noAudit, disciplineLookup }) };
  }
  const stored = (repository: UserRepository, id = 'user-teacher') => repository.findById(id);

  it('keeps the stored ids and never calls the lookup when disciplineIds is not sent', async () => {
    const { service, findByIds, repository } = await withStale();
    expect(await service.update('user-teacher', { name: 'Docente Editado' }, 'user-test'))
      .toMatchObject({ ok: true, user: { name: 'Docente Editado', disciplineIds: ['d-basket', 'removed'] } });
    expect(findByIds).not.toHaveBeenCalled();
    expect((await stored(repository))?.disciplineIds).toEqual(['d-basket', 'removed']);
  });

  it('keeps the stored ids when no lookup is configured', async () => {
    const { service } = await withStale(null);
    expect(await service.update('user-teacher', { name: 'Sin Lookup' }, 'user-test')).toMatchObject({ ok: true, user: { disciplineIds: ['d-basket', 'removed'] } });
    expect(await service.update('user-teacher', { disciplineIds: ['d-basket', 'removed'] }, 'user-test')).toMatchObject({ ok: true, user: { disciplineIds: ['d-basket', 'removed'] } });
    expect(await service.update('user-teacher', { disciplineIds: ['d-basket', 'd-volley'] }, 'user-test')).toEqual({ ok: false, failure: 'invalid' });
  });

  it('does not call the lookup when the body sets a non-teacher role, even with disciplineIds', async () => {
    const { service, findByIds, repository } = await withStale();
    expect(await service.update('user-teacher', { role: 'secretary', disciplineIds: ['d-basket'] }, 'user-test')).toMatchObject({ ok: true, user: { role: 'secretary' } });
    expect(findByIds).not.toHaveBeenCalled();
    expect(await stored(repository)).not.toHaveProperty('disciplineIds');
  });

  it('drops only the stale stored id when the full list is sent back', async () => {
    const { service } = await withStale();
    expect(await service.update('user-teacher', { disciplineIds: ['d-basket', 'removed'] }, 'user-test')).toMatchObject({ ok: true, user: { disciplineIds: ['d-basket'] } });
  });

  it('still rejects a new unknown id, even next to a stale stored one', async () => {
    const { service } = await withStale();
    expect(await service.update('user-teacher', { disciplineIds: ['d-basket', 'removed', 'never-existed'] }, 'user-test')).toEqual({ ok: false, failure: 'invalid' });
  });

  it('clears the ids when a teacher becomes a secretary, and gives a new teacher none or the sent ones', async () => {
    const { service, repository } = await withStale();
    const demoted = await service.update('user-teacher', { role: 'secretary' }, 'user-test');
    expect(demoted.ok).toBe(true);
    expect(demoted.ok && 'disciplineIds' in demoted.user).toBe(false);
    expect(await stored(repository)).not.toHaveProperty('disciplineIds');
    expect(await service.update('user-teacher', { role: 'teacher' }, 'user-test')).toMatchObject({ ok: true, user: { role: 'teacher', disciplineIds: [] } });
    expect(await service.update('user-secretary', { role: 'teacher', disciplineIds: ['d-volley'] }, 'user-test')).toMatchObject({ ok: true, user: { disciplineIds: ['d-volley'] } });
  });

  it('does not revert a role change made while the lookup was running', async () => {
    let repository!: UserRepository;
    const lookup: DisciplineIdLookup = {
      findByIds: async (ids) => {
        await repository.update('user-teacher', (user) => ({ ok: true, user: { ...user, role: 'secretary' } }));
        return ids.filter((id) => known.includes(id)).map((id) => ({ id }));
      },
    };
    const context = await withStale(lookup);
    repository = context.repository;
    const result = await context.service.update('user-teacher', { disciplineIds: ['d-basket'] }, 'user-test');
    expect(result.ok && result.user.role).toBe('secretary');
    expect(result.ok && 'disciplineIds' in result.user).toBe(false);
    expect((await stored(repository))?.role).toBe('secretary');
  });
});
