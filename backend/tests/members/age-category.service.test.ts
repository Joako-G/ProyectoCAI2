import { describe, expect, it } from 'vitest';
import { createAgeCategoryService } from '../../src/modules/members/age-category.service.js';
import { createPgAgeCategoryRepository } from '../../src/modules/members/pg-age-category.repository.js';
import type { AgeCategoryInput } from '../../src/modules/members/age-category.types.js';
import { ConflictError, NotFoundError } from '../../src/shared/errors.js';
import { noAudit } from '../audit/helpers.js';
import { resetTables, sharedPool } from '../helpers/postgres.js';

const TODAY = new Date('2026-12-20T15:00:00Z');

const u13: AgeCategoryInput = { name: 'U13', minAge: 12, maxAge: 13, sortOrder: 1 };
const u15: AgeCategoryInput = { name: 'U15', minAge: 14, maxAge: 15, sortOrder: 2 };

async function setup() {
  const pool = await sharedPool();
  await resetTables(pool, 'member_categories');
  const repository = createPgAgeCategoryRepository(pool);
  return { service: createAgeCategoryService({ repository, audit: noAudit, now: () => TODAY }) };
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

  it('allows overlapping ranges, as the retired Mayor 18+ and Vitalicia 65+ did', async () => {
    const { service } = await setup();
    await service.create({ name: 'Mayor', minAge: 18, sortOrder: 3 }, 'user-test');
    const vitalicia = await service.create({ name: 'Vitalicia', minAge: 65, sortOrder: 4 }, 'user-test');
    expect(vitalicia.minAge).toBe(65);
    expect(await service.list()).toHaveLength(2);
  });

  it('allows a gap between ranges: the secretary may load them one at a time', async () => {
    const { service } = await setup();
    await service.create(u13, 'user-test');
    await service.create({ name: 'U17', minAge: 16, maxAge: 17, sortOrder: 3 }, 'user-test');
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
    expect((await service.update(created.id, { name: 'U13', minAge: 12, sortOrder: 1 }, 'user-test')).maxAge).toBeUndefined();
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
