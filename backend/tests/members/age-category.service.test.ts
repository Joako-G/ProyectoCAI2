import { describe, expect, it } from 'vitest';
import { createAgeCategoryService } from '../../src/modules/members/age-category.service.js';
import { createPgAgeCategoryRepository } from '../../src/modules/members/pg-age-category.repository.js';
import type { AgeCategoryInput } from '../../src/modules/members/age-category.types.js';
import { ConflictError, NotFoundError, ValidationError } from '../../src/shared/errors.js';
import { noAudit } from '../audit/helpers.js';
import { resetTables, sharedPool } from '../helpers/postgres.js';
import { BASKET, fakeDisciplineLookup, RETIRED, VOLLEY } from './helpers.js';

const TODAY = new Date('2026-12-20T15:00:00Z');

const u13: AgeCategoryInput = { disciplineId: BASKET, name: 'U13', minAge: 12, maxAge: 13, sortOrder: 1 };
const u15: AgeCategoryInput = { disciplineId: BASKET, name: 'U15', minAge: 14, maxAge: 15, sortOrder: 2 };

async function setup() {
  const pool = await sharedPool();
  await resetTables(pool, 'member_categories');
  const repository = createPgAgeCategoryRepository(pool);
  const service = createAgeCategoryService({ repository, disciplineLookup: fakeDisciplineLookup(), audit: noAudit, now: () => TODAY });
  /** A category loaded before migration 217, as it left it: with no discipline. */
  const storeLegacy = async (name: string, minAge: number, maxAge: number) => {
    const id = `legacy-${name}`;
    await pool.query(
      `INSERT INTO member_categories (id, name, name_key, min_age, max_age, sort_order, status) VALUES ($1, $2, lower($2), $3, $4, 0, 'active')`,
      [id, name, minAge, maxAge],
    );
    return id;
  };
  return { service, storeLegacy };
}

async function fieldErrors(run: Promise<unknown>): Promise<Record<string, string>> {
  const error = await run.then(() => undefined, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).fieldErrors;
}

describe('age category service', () => {
  it('starts with no categories at all: the table ships empty', async () => {
    const { service } = await setup();
    expect(await service.list()).toEqual([]);
  });

  it('creates an active category with an id and a timestamp', async () => {
    const { service } = await setup();
    const category = await service.create(u13, 'user-test');
    expect(category).toMatchObject({ ...u13, status: 'active', createdAt: TODAY.toISOString() });
    expect(category.id).toBeTruthy();
    expect(category.deactivatedAt).toBeUndefined();
  });

  describe('the ages of one discipline', () => {
    const fourToSix = { ...u13, name: 'U6', minAge: 4, maxAge: 6 };

    it.each([
      ['shares its last age, the owner\'s "4 to 6" and "6 to 9"', { minAge: 6, maxAge: 9 }],
      ['shares its first age', { minAge: 2, maxAge: 4 }],
      ['falls inside it', { minAge: 5, maxAge: 5 }],
      ['contains it', { minAge: 3, maxAge: 9 }],
      ['has no upper bound and starts inside it', { minAge: 5, maxAge: undefined }],
    ])('refuses a range that %s, naming the category that has the age', async (_name, range) => {
      const { service } = await setup();
      await service.create(fourToSix, 'user-test');
      expect(await fieldErrors(service.create({ ...u13, name: 'Otra', ...range }, 'user-test')))
        .toEqual({ minAge: 'These ages are already covered by the category U6' });
      expect(await service.list()).toHaveLength(1);
    });

    it('accepts ranges that follow one another', async () => {
      const { service } = await setup();
      await service.create(fourToSix, 'user-test');
      await service.create({ ...u13, name: 'U9', minAge: 7, maxAge: 9 }, 'user-test');
      expect(await service.list()).toHaveLength(2);
    });

    it('refuses an update that takes the ages of another category, and accepts one that only moves its own', async () => {
      const { service } = await setup();
      await service.create(u13, 'user-test');
      const created = await service.create(u15, 'user-test');
      expect(await fieldErrors(service.update(created.id, { ...u15, minAge: 13 }, 'user-test'))).toHaveProperty('minAge');
      expect((await service.update(created.id, { ...u15, maxAge: 16 }, 'user-test')).maxAge).toBe(16);
    });

    it('does not count a retired category, which refuses to come back while another one has its ages', async () => {
      const { service } = await setup();
      const old = await service.create(u13, 'user-test');
      await service.deactivate(old.id, 'user-test');
      await service.create({ ...u13, name: 'Sub 13' }, 'user-test');
      await expect(service.reactivate(old.id, 'user-test')).rejects.toThrow(new ConflictError('Its ages are already covered by the category Sub 13'));
    });

    it('are independent of the ages and names of any other discipline', async () => {
      const { service } = await setup();
      await service.create(u13, 'user-test');
      const volley = await service.create({ ...u13, disciplineId: VOLLEY, minAge: 11 }, 'user-test');
      expect(volley).toMatchObject({ name: 'U13', disciplineId: VOLLEY, minAge: 11 });
    });
  });

  describe('its discipline', () => {
    it('must exist and be active', async () => {
      const { service } = await setup();
      expect(await fieldErrors(service.create({ ...u13, disciplineId: 'nope' }, 'user-test'))).toHaveProperty('disciplineId');
      expect(await fieldErrors(service.create({ ...u13, disciplineId: RETIRED }, 'user-test'))).toHaveProperty('disciplineId');
      const created = await service.create(u13, 'user-test');
      expect(await fieldErrors(service.update(created.id, { ...u13, disciplineId: RETIRED }, 'user-test'))).toHaveProperty('disciplineId');
    });

    it('may be changed, and then its names and ages are the ones checked', async () => {
      const { service } = await setup();
      const created = await service.create(u13, 'user-test');
      await service.create({ ...u15, disciplineId: VOLLEY }, 'user-test');
      expect((await service.update(created.id, { ...u13, disciplineId: VOLLEY }, 'user-test')).disciplineId).toBe(VOLLEY);
      expect(await fieldErrors(service.update(created.id, { ...u13, disciplineId: VOLLEY, maxAge: 14 }, 'user-test'))).toHaveProperty('minAge');
    });

    it('is missing on the categories loaded before migration 217, which never get in the way and can be given one', async () => {
      const { service, storeLegacy } = await setup();
      const id = await storeLegacy('Becados', 5, 90);
      expect(await service.getById(id)).not.toHaveProperty('disciplineId');
      await service.create(u13, 'user-test');
      expect(await fieldErrors(service.update(id, { ...u13, name: 'Becados', disciplineId: '' }, 'user-test'))).toHaveProperty('disciplineId');
      expect((await service.update(id, { ...u15, name: 'Becados' }, 'user-test')).disciplineId).toBe(BASKET);
    });

    it('missing does not stop a category from being retired and brought back', async () => {
      const { service, storeLegacy } = await setup();
      const id = await storeLegacy('Becados', 5, 90);
      await storeLegacy('Infantil', 3, 5);
      await service.deactivate(id, 'user-test');
      expect((await service.reactivate(id, 'user-test')).status).toBe('active');
    });
  });

  it('allows a gap between ranges: the secretary may load them one at a time', async () => {
    const { service } = await setup();
    await service.create(u13, 'user-test');
    await service.create({ disciplineId: BASKET, name: 'U17', minAge: 16, maxAge: 17, sortOrder: 3 }, 'user-test');
    expect(await service.list()).toHaveLength(2);
  });

  it('rejects a name already taken, ignoring case and accents', async () => {
    const { service } = await setup();
    await service.create({ ...u13, name: 'Infantil' }, 'user-test');
    await expect(service.create({ ...u15, name: 'infántil' }, 'user-test')).rejects.toThrow(ConflictError);
  });

  it('rejects a name taken by an inactive category, so a retired name is never reused', async () => {
    const { service } = await setup();
    const created = await service.create(u13, 'user-test');
    await service.deactivate(created.id, 'user-test');
    await expect(service.create({ ...u15, name: 'U13' }, 'user-test')).rejects.toThrow(ConflictError);
  });

  it('updates the range the federation changed', async () => {
    const { service } = await setup();
    const created = await service.create(u13, 'user-test');
    const updated = await service.update(created.id, { ...u13, minAge: 11 }, 'user-test');
    expect(updated).toMatchObject({ id: created.id, minAge: 11, maxAge: 13, status: 'active' });
  });

  it('lets a category keep its own name on update', async () => {
    const { service } = await setup();
    const created = await service.create(u13, 'user-test');
    expect((await service.update(created.id, { ...u13, sortOrder: 9 }, 'user-test')).name).toBe('U13');
  });

  it('clears the upper bound when an update omits it', async () => {
    const { service } = await setup();
    const created = await service.create(u13, 'user-test');
    expect((await service.update(created.id, { disciplineId: BASKET, name: 'U13', minAge: 12, sortOrder: 1 }, 'user-test')).maxAge).toBeUndefined();
  });

  it('retires a category by deactivating it, never by deleting it', async () => {
    const { service } = await setup();
    const created = await service.create(u13, 'user-test');
    const deactivated = await service.deactivate(created.id, 'user-test');
    expect(deactivated).toMatchObject({ id: created.id, status: 'inactive', deactivatedAt: '2026-12-20' });
    expect(await service.list()).toHaveLength(1);
  });

  it('rejects deactivating a category that is already inactive', async () => {
    const { service } = await setup();
    const created = await service.create(u13, 'user-test');
    await service.deactivate(created.id, 'user-test');
    await expect(service.deactivate(created.id, 'user-test')).rejects.toThrow(ConflictError);
  });

  it('reactivates a category and clears its deactivation date', async () => {
    const { service } = await setup();
    const created = await service.create(u13, 'user-test');
    await service.deactivate(created.id, 'user-test');
    const reactivated = await service.reactivate(created.id, 'user-test');
    expect(reactivated.status).toBe('active');
    expect(reactivated.deactivatedAt).toBeUndefined();
  });

  it('rejects reactivating a category that is already active', async () => {
    const { service } = await setup();
    const created = await service.create(u13, 'user-test');
    await expect(service.reactivate(created.id, 'user-test')).rejects.toThrow(ConflictError);
  });

  it('lists in the order the secretary chose, not the order they were created', async () => {
    const { service } = await setup();
    await service.create({ ...u15, sortOrder: 1 }, 'user-test');
    await service.create({ ...u13, sortOrder: 2 }, 'user-test');
    expect((await service.list()).map((category) => category.name)).toEqual(['U15', 'U13']);
  });

  it('filters by status so the member form can ask for the active ones only', async () => {
    const { service } = await setup();
    const created = await service.create(u13, 'user-test');
    await service.create(u15, 'user-test');
    await service.deactivate(created.id, 'user-test');
    expect((await service.list({ status: 'active' })).map((category) => category.name)).toEqual(['U15']);
    expect((await service.list({ status: 'inactive' })).map((category) => category.name)).toEqual(['U13']);
  });

  it('reports an unknown id as not found', async () => {
    const { service } = await setup();
    await expect(service.getById('nope')).rejects.toThrow(NotFoundError);
  });
});
