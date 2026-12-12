import { describe, expect, it } from 'vitest';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createUserService } from '../../src/modules/users/user.service.js';
import { validRole } from '../../src/modules/users/user.validation.js';
import { createTestUsers, emailFor, TEST_PASSWORD } from '../authorization/helpers.js';
import { noAudit } from '../audit/helpers.js';

describe('user roles', () => {
  it('accepts only the three current roles', () => {
    for (const role of ['secretary', 'head_secretary', 'teacher']) expect(validRole(role)).toBe(true);
    for (const role of ['admin', 'member', 'owner', '', undefined, 1]) expect(validRole(role)).toBe(false);
  });

  it('maps legacy stored roles when users are read', async () => {
    const { repository } = await createTestUsers(['admin', 'member', 'teacher']);
    expect((await repository.list()).map((user) => user.role)).toEqual(['head_secretary', 'secretary', 'teacher']);
  });

  it('lets a legacy admin log in as head_secretary', async () => {
    const { repository } = await createTestUsers(['admin']);
    const user = await createAuthService(repository).login({ email: emailFor('admin'), password: TEST_PASSWORD });
    expect(user?.role).toBe('head_secretary');
  });

  it('rejects legacy roles on create and update', async () => {
    const { repository } = await createTestUsers(['head_secretary']);
    const service = createUserService(repository, { audit: noAudit });
    const base = { name: 'Some Name', email: 'new@club.test', password: 'ValidPass123!' };
    for (const role of ['admin', 'member']) expect(await service.create({ ...base, role }, 'user-test')).toEqual({ ok: false, failure: 'invalid' });
    expect(await service.update('user-head_secretary', { role: 'admin' }, 'user-test')).toEqual({ ok: false, failure: 'invalid' });
    expect((await service.create({ ...base, role: 'teacher' }, 'user-test')).ok).toBe(true);
  });

  it('stores the migrated role name on the next save', async () => {
    const { repository, pool } = await createTestUsers(['admin']);
    expect((await createUserService(repository, { audit: noAudit }).update('user-admin', { name: 'Renamed Admin' }, 'user-test')).ok).toBe(true);
    expect((await pool.query("SELECT role FROM users WHERE id = 'user-admin'")).rows[0].role).toBe('head_secretary');
  });

  it('does not resolve stored roles through the object prototype', async () => {
    const { repository } = await createTestUsers(['constructor', 'toString', '__proto__', 'hasOwnProperty']);
    expect((await repository.list()).map((user) => user.role)).toEqual(['constructor', 'toString', '__proto__', 'hasOwnProperty']);
  });
});

describe('last head secretary guard', () => {
  const snapshot = async (pool: Awaited<ReturnType<typeof createTestUsers>>['pool']) =>
    JSON.stringify((await pool.query('SELECT * FROM users ORDER BY seq')).rows);

  it('rejects demoting the last head secretary, including self-demotion, and leaves the accounts unchanged', async () => {
    const { repository, pool } = await createTestUsers(['head_secretary', 'secretary']);
    const before = await snapshot(pool);
    const service = createUserService(repository, { audit: noAudit });
    expect(await service.update('user-head_secretary', { role: 'secretary' }, 'user-test')).toEqual({ ok: false, failure: 'last-head-secretary' });
    expect(await service.update('user-head_secretary', { role: 'teacher', name: 'Other Name' }, 'user-test')).toEqual({ ok: false, failure: 'last-head-secretary' });
    expect(await snapshot(pool)).toBe(before);
    expect((await repository.findById('user-head_secretary'))?.role).toBe('head_secretary');
  });

  it('rejects deactivating the last head secretary, by update or by delete', async () => {
    const { repository } = await createTestUsers(['head_secretary', 'secretary']);
    const service = createUserService(repository, { audit: noAudit });
    expect(await service.update('user-head_secretary', { active: false }, 'user-test')).toEqual({ ok: false, failure: 'last-head-secretary' });
    expect(await service.deactivate('user-head_secretary', 'user-test')).toEqual({ ok: false, failure: 'last-head-secretary' });
  });

  it('allows the change while another active head secretary remains, and other edits on the last one', async () => {
    const { repository } = await createTestUsers(['head_secretary', 'secretary']);
    const service = createUserService(repository, { audit: noAudit });
    expect((await service.update('user-head_secretary', { name: 'Renamed Head' }, 'user-test')).ok).toBe(true);
    expect((await service.create({ name: 'Second Head', email: 'second@club.test', role: 'head_secretary', password: 'ValidPass123!' }, 'user-test')).ok).toBe(true);
    expect((await service.update('user-head_secretary', { role: 'secretary' }, 'user-test')).ok).toBe(true);
    expect((await service.deactivate('user-secretary', 'user-test')).ok).toBe(true);
  });

  it('still counts only active heads: an inactive head does not protect the last active one', async () => {
    const { repository } = await createTestUsers(['head_secretary']);
    await repository.insert({ id: 'b', name: 'Inactive Head', email: 'b@club.test', passwordHash: 'salt:hash', role: 'head_secretary', active: false });
    expect(await createUserService(repository, { audit: noAudit }).deactivate('user-head_secretary', 'user-test')).toEqual({ ok: false, failure: 'last-head-secretary' });
  });
});
