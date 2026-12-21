import { randomUUID } from 'node:crypto';
import { toIsoDate } from '../../shared/date.js';
import { ConflictError, NotFoundError } from '../../shared/errors.js';
import { foldText as fold } from '../../shared/text.js';
import { changedFields } from '../audit/audit.fields.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import type { AgeCategoryRepository } from './age-category.repository.js';
import type { AgeCategory, AgeCategoryInput, AgeCategoryListQuery } from './age-category.types.js';
import { validateAgeCategoryInput } from './age-category.validation.js';

export interface AgeCategoryServiceDeps {
  repository: AgeCategoryRepository;
  audit: AuditRecorder;
  now?: () => Date;
}

function findIndex(categories: AgeCategory[], id: string): number {
  const index = categories.findIndex((category) => category.id === id);
  if (index === -1) throw new NotFoundError('Category not found');
  return index;
}

/**
 * Names are unique ignoring case and accents, inactive categories included. A retired name stays taken on purpose:
 * members keep holding it, so letting a different range claim it would silently change what those members mean.
 */
function assertNameAvailable(categories: AgeCategory[], name: string, ownId?: string): void {
  const wanted = fold(name);
  if (categories.some((category) => fold(category.name) === wanted && category.id !== ownId)) {
    throw new ConflictError('A category with this name already exists');
  }
}

function replaceAt(categories: AgeCategory[], index: number, category: AgeCategory): AgeCategory[] {
  return categories.map((current, i) => (i === index ? category : current));
}

/**
 * The member categories the secretaries manage (`odd/tasks/configuracion-categorias.md`). Nothing here checks that the
 * ranges tile the ages: they may overlap, as the retired `Mayor 18+` and `Vitalicia 65+` did, and they may leave gaps
 * while the secretary is still loading what the federation sent.
 */
export function createAgeCategoryService({ repository, audit, now = () => new Date() }: AgeCategoryServiceDeps) {
  return {
    async create(raw: AgeCategoryInput, actorId: string): Promise<AgeCategory> {
      const input = validateAgeCategoryInput(raw);
      const created = await repository.mutate((categories) => {
        assertNameAvailable(categories, input.name);
        const category: AgeCategory = { ...input, id: randomUUID(), status: 'active', createdAt: now().toISOString() };
        return { categories: [...categories, category], result: category };
      });
      await audit.record({ actorId, action: 'create', entityType: 'member_category', entityId: created.id });
      return created;
    },

    async update(id: string, raw: AgeCategoryInput, actorId: string): Promise<AgeCategory> {
      const input = validateAgeCategoryInput(raw);
      let before!: AgeCategory;
      const updated = await repository.mutate((categories) => {
        const index = findIndex(categories, id);
        before = categories[index]!;
        assertNameAvailable(categories, input.name, id);
        // The upper bound is optional: an update without it clears it instead of keeping the old one.
        const { maxAge: _maxAge, ...current } = categories[index]!;
        const category: AgeCategory = { ...current, ...input };
        return { categories: replaceAt(categories, index, category), result: category };
      });
      await audit.record({
        actorId,
        action: 'update',
        entityType: 'member_category',
        entityId: updated.id,
        changedFields: changedFields({ ...before }, { ...updated }),
      });
      return updated;
    },

    /** Retires a category: it stops being offered, and every member that holds its name keeps holding it. */
    async deactivate(id: string, actorId: string): Promise<AgeCategory> {
      const deactivated = await repository.mutate((categories) => {
        const index = findIndex(categories, id);
        const current = categories[index]!;
        if (current.status === 'inactive') throw new ConflictError('Category is already inactive');
        const category: AgeCategory = { ...current, status: 'inactive', deactivatedAt: toIsoDate(now()) };
        return { categories: replaceAt(categories, index, category), result: category };
      });
      await audit.record({ actorId, action: 'deactivate', entityType: 'member_category', entityId: deactivated.id });
      return deactivated;
    },

    async reactivate(id: string, actorId: string): Promise<AgeCategory> {
      const reactivated = await repository.mutate((categories) => {
        const index = findIndex(categories, id);
        const { deactivatedAt: _deactivatedAt, ...current } = categories[index]!;
        if (current.status === 'active') throw new ConflictError('Category is already active');
        const category: AgeCategory = { ...current, status: 'active' };
        return { categories: replaceAt(categories, index, category), result: category };
      });
      await audit.record({ actorId, action: 'reactivate', entityType: 'member_category', entityId: reactivated.id });
      return reactivated;
    },

    async getById(id: string): Promise<AgeCategory> {
      const categories = await repository.list();
      return categories[findIndex(categories, id)]!;
    },

    /** The repository already returns them in the secretary's order, so a filter never reorders them. */
    async list({ status }: AgeCategoryListQuery = {}): Promise<AgeCategory[]> {
      const categories = await repository.list();
      return status ? categories.filter((category) => category.status === status) : categories;
    },
  };
}

export type AgeCategoryService = ReturnType<typeof createAgeCategoryService>;
