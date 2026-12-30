import { randomUUID } from 'node:crypto';
import { toIsoDate } from '../../shared/date.js';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { foldText as fold } from '../../shared/text.js';
import { changedFields } from '../audit/audit.fields.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import type { AgeCategoryRepository } from './age-category.repository.js';
import { rangesOverlap, type AgeCategory, type AgeCategoryInput, type AgeCategoryListQuery } from './age-category.types.js';
import { validateAgeCategoryInput } from './age-category.validation.js';
import type { DisciplineLookup, DisciplineRef } from './discipline-lookup.js';

export interface AgeCategoryServiceDeps {
  repository: AgeCategoryRepository;
  disciplineLookup: DisciplineLookup;
  audit: AuditRecorder;
  now?: () => Date;
}

function findIndex(categories: AgeCategory[], id: string): number {
  const index = categories.findIndex((category) => category.id === id);
  if (index === -1) throw new NotFoundError('Category not found');
  return index;
}

/**
 * Names are unique within a discipline, ignoring case and accents, inactive categories included. A retired name stays taken on purpose:
 * members keep holding it, so letting a different range claim it would silently change what those members mean.
 */
function assertNameAvailable(categories: AgeCategory[], { disciplineId, name }: AgeCategoryInput, ownId?: string): void {
  const wanted = fold(name);
  if (categories.some((category) => category.disciplineId === disciplineId && fold(category.name) === wanted && category.id !== ownId)) {
    throw new ConflictError('A category with this name already exists in the discipline');
  }
}

/** The active category of the same discipline that already covers one of these ages, if there is one. */
function findOverlap(categories: AgeCategory[], range: Pick<AgeCategory, 'disciplineId' | 'minAge' | 'maxAge'>, ownId?: string): AgeCategory | undefined {
  return categories.find((category) =>
    category.id !== ownId && category.status === 'active' && category.disciplineId === range.disciplineId && rangesOverlap(category, range));
}

/**
 * The owner's rule: an age belongs to one category of a discipline at most, which is what lets the registration show
 * the member's category on its own. A retired category does not count: the federation replaces a name with another one
 * that covers the same ages.
 */
function assertAgesFree(categories: AgeCategory[], input: AgeCategoryInput, ownId?: string): void {
  const taken = findOverlap(categories, input, ownId);
  if (taken) throw new ValidationError({ minAge: `These ages are already covered by the category ${taken.name}` });
}

/** The discipline must exist, and be active unless the category already belonged to it. */
function assertDisciplineAssignable(disciplineId: string, found: readonly DisciplineRef[], current?: string): void {
  const discipline = found.find(({ id }) => id === disciplineId);
  if (!discipline) throw new ValidationError({ disciplineId: `Unknown discipline: ${disciplineId}` });
  if (discipline.status !== 'active' && disciplineId !== current) {
    throw new ValidationError({ disciplineId: 'An inactive discipline cannot be given a category' });
  }
}

function replaceAt(categories: AgeCategory[], index: number, category: AgeCategory): AgeCategory[] {
  return categories.map((current, i) => (i === index ? category : current));
}

/**
 * The categories of each discipline, managed by the secretaries (`odd/tasks/discipline-categories.md`). The ranges of
 * one discipline may leave gaps, while the secretary is still loading what the federation sent, but never overlap.
 * Two disciplines are independent of each other in names and in ages.
 */
export function createAgeCategoryService({ repository, disciplineLookup, audit, now = () => new Date() }: AgeCategoryServiceDeps) {
  return {
    async create(raw: AgeCategoryInput, actorId: string): Promise<AgeCategory> {
      const input = validateAgeCategoryInput(raw);
      assertDisciplineAssignable(input.disciplineId, await disciplineLookup.findByIds([input.disciplineId]));
      const created = await repository.mutate((categories) => {
        assertNameAvailable(categories, input);
        assertAgesFree(categories, input);
        const category: AgeCategory = { ...input, id: randomUUID(), status: 'active', createdAt: now().toISOString() };
        return { categories: [...categories, category], result: category };
      });
      await audit.record({ actorId, action: 'create', entityType: 'member_category', entityId: created.id });
      return created;
    },

    async update(id: string, raw: AgeCategoryInput, actorId: string): Promise<AgeCategory> {
      const input = validateAgeCategoryInput(raw);
      const found = await disciplineLookup.findByIds([input.disciplineId]);
      let before!: AgeCategory;
      const updated = await repository.mutate((categories) => {
        const index = findIndex(categories, id);
        before = categories[index]!;
        assertDisciplineAssignable(input.disciplineId, found, before.disciplineId);
        assertNameAvailable(categories, input, id);
        // A retired category covers nobody new, so its range is only checked when it is brought back.
        if (before.status === 'active') assertAgesFree(categories, input, id);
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
        const taken = current.disciplineId === undefined ? undefined : findOverlap(categories, current, id);
        if (taken) throw new ConflictError(`Its ages are already covered by the category ${taken.name}`);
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
