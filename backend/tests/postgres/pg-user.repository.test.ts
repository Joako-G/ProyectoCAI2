import { describe, expect, it } from 'vitest';
import { createPgUserRepository } from '../../src/modules/users/pg-user.repository.js';
import type { UserRepository } from '../../src/modules/users/user.repository.js';
import type { DemoUser } from '../../src/modules/users/user.types.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();
const repository = (): UserRepository => createPgUserRepository(db.pool);

const user = (overrides: Partial<DemoUser> = {}): DemoUser => ({
  id: 'u1', name: 'Ana Gómez', email: 'ana@club.test', passwordHash: 'salt:hash', role: 'secretary', active: true, ...overrides,
});

const keep = (current: DemoUser) => ({ ok: true as const, user: current });

describe('pg user repository', () => {
  it('lists the accounts in the order they were inserted, and keeps that order after an update', async () => {
    const users = repository();
    await users.insert(user({ id: 'b', email: 'b@club.test' }));
    await users.insert(user({ id: 'a', email: 'a@club.test' }));
    await users.update('b', (current) => ({ ok: true, user: { ...current, name: 'Renamed' } }));
    expect((await users.list()).map(({ id }) => id)).toEqual(['b', 'a']);
  });

  it('finds an account by id and by email, ignoring the case of the email', async () => {
    const users = repository();
    await users.insert(user({ email: 'Ana@Club.Test' }));
    expect((await users.findById('u1'))?.email).toBe('Ana@Club.Test');
    expect((await users.findByEmail('ANA@club.test'))?.id).toBe('u1');
    expect(await users.findById('missing')).toBeUndefined();
    expect(await users.findByEmail('missing@club.test')).toBeUndefined();
  });

  it('refuses a second account with the same email in any case', async () => {
    const users = repository();
    expect(await users.insert(user())).toEqual({ ok: true });
    expect(await users.insert(user({ id: 'u2', email: 'ANA@CLUB.TEST' }))).toEqual({ ok: false, failure: 'duplicate-email' });
    expect(await users.list()).toHaveLength(1);
  });

  it('gives disciplines to teachers only, an empty list when none are stored', async () => {
    const users = repository();
    await users.insert(user({ id: 't', email: 't@club.test', role: 'teacher' }));
    await users.insert(user({ id: 's', email: 's@club.test', role: 'secretary', disciplineIds: ['d1'] }));
    const [teacher, secretary] = await users.list();
    expect(teacher?.disciplineIds).toEqual([]);
    expect(secretary).not.toHaveProperty('disciplineIds');
  });

  it('maps the legacy roles when users are read, and never through the object prototype', async () => {
    const users = repository();
    for (const [index, role] of ['admin', 'member', 'constructor', '__proto__'].entries()) {
      await db.pool.query(`INSERT INTO users (id, name, email, password_hash, role, active) VALUES ($1, 'N', $2, 'x', $3, true)`, [`u${index}`, `u${index}@club.test`, role]);
    }
    expect((await users.list()).map(({ role }) => role)).toEqual(['head_secretary', 'secretary', 'constructor', '__proto__']);
  });

  describe('update', () => {
    it('applies the change to the stored account and returns it with the previous one', async () => {
      const users = repository();
      await users.insert(user());
      const result = await users.update('u1', (current) => ({ ok: true, user: { ...current, name: 'Ana María', active: false } }));
      expect(result).toMatchObject({ ok: true, previous: { name: 'Ana Gómez', active: true }, user: { name: 'Ana María', active: false } });
      expect((await users.findById('u1'))?.name).toBe('Ana María');
    });

    it('answers not-found for an unknown id and invalid when the change refuses', async () => {
      const users = repository();
      await users.insert(user());
      expect(await users.update('missing', keep)).toEqual({ ok: false, failure: 'not-found' });
      expect(await users.update('u1', () => ({ ok: false, failure: 'invalid' }))).toEqual({ ok: false, failure: 'invalid' });
    });

    it('refuses an email another account already uses, and keeps the account as it was', async () => {
      const users = repository();
      await users.insert(user());
      await users.insert(user({ id: 'u2', email: 'luis@club.test' }));
      const result = await users.update('u2', (current) => ({ ok: true, user: { ...current, email: 'ANA@club.test', name: 'Other' } }));
      expect(result).toEqual({ ok: false, failure: 'duplicate-email' });
      expect(await users.findById('u2')).toMatchObject({ email: 'luis@club.test', name: 'Ana Gómez' });
    });

    it('lets an account keep its own email in another case', async () => {
      const users = repository();
      await users.insert(user());
      expect((await users.update('u1', (current) => ({ ok: true, user: { ...current, email: 'ANA@club.test' } }))).ok).toBe(true);
    });

    it('refuses a change that leaves no active head secretary, and keeps the account as it was', async () => {
      const users = repository();
      await users.insert(user({ id: 'h', email: 'h@club.test', role: 'head_secretary' }));
      await users.insert(user());
      expect(await users.update('h', (current) => ({ ok: true, user: { ...current, role: 'secretary' } }))).toEqual({ ok: false, failure: 'last-head-secretary' });
      expect(await users.update('h', (current) => ({ ok: true, user: { ...current, active: false } }))).toEqual({ ok: false, failure: 'last-head-secretary' });
      expect(await users.findById('h')).toMatchObject({ role: 'head_secretary', active: true });
    });

    it('allows the change while another active head secretary remains, and other edits on the last one', async () => {
      const users = repository();
      await users.insert(user({ id: 'h1', email: 'h1@club.test', role: 'head_secretary' }));
      expect((await users.update('h1', (current) => ({ ok: true, user: { ...current, name: 'Renamed' } }))).ok).toBe(true);
      await users.insert(user({ id: 'h2', email: 'h2@club.test', role: 'head_secretary' }));
      expect((await users.update('h1', (current) => ({ ok: true, user: { ...current, role: 'secretary' } }))).ok).toBe(true);
    });

    it('counts only active heads: an inactive head does not protect the last active one', async () => {
      const users = repository();
      await users.insert(user({ id: 'a', email: 'a@club.test', role: 'head_secretary' }));
      await users.insert(user({ id: 'b', email: 'b@club.test', role: 'head_secretary', active: false }));
      expect(await users.update('a', (current) => ({ ok: true, user: { ...current, active: false } }))).toEqual({ ok: false, failure: 'last-head-secretary' });
    });

    it('does not guard a store that had no active head secretary to begin with', async () => {
      const users = repository();
      await users.insert(user());
      expect((await users.update('u1', (current) => ({ ok: true, user: { ...current, active: false } }))).ok).toBe(true);
    });
  });

  describe('setDisciplineTeachers', () => {
    it('gives the discipline to exactly these teachers and takes it from every other one', async () => {
      const users = repository();
      await users.insert(user({ id: 't1', email: 't1@club.test', role: 'teacher', disciplineIds: ['d1', 'd2'] }));
      await users.insert(user({ id: 't2', email: 't2@club.test', role: 'teacher', disciplineIds: ['d2'] }));
      await users.insert(user({ id: 's', email: 's@club.test', role: 'secretary' }));
      await users.setDisciplineTeachers('d2', ['t2', 's']);
      expect(await users.findById('t1')).toMatchObject({ disciplineIds: ['d1'] });
      expect(await users.findById('t2')).toMatchObject({ disciplineIds: ['d2'] });
      expect(await users.findById('s')).not.toHaveProperty('disciplineIds');
      await users.setDisciplineTeachers('d3', ['t1']);
      expect(await users.findById('t1')).toMatchObject({ disciplineIds: ['d1', 'd3'] });
    });
  });
});
