import type { Category } from '../types/category';

/** A category of `buildDiscipline()` as the API returns it; override only what the test is about. */
export function buildCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: 'cat-1',
    disciplineId: 'disc-1',
    name: 'U13',
    minAge: 12,
    maxAge: 13,
    sortOrder: 0,
    status: 'active',
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

/**
 * The categories the club had hardcoded before they became rows, with their old ranges. Tests use them to prove
 * the data-driven rule still answers exactly as the retired union did; the app never ships them. They belong to `buildDiscipline()`, like every fixture.
 */
export const retiredClubCategories: Category[] = [
  buildCategory({ id: 'cat-infantil', name: 'Infantil', minAge: 2, maxAge: 12, sortOrder: 0 }),
  buildCategory({ id: 'cat-cadete', name: 'Cadete', minAge: 13, maxAge: 17, sortOrder: 1 }),
  buildCategory({ id: 'cat-mayor', name: 'Mayor', minAge: 18, maxAge: undefined, sortOrder: 2 }),
  buildCategory({ id: 'cat-vitalicia', name: 'Vitalicia', minAge: 65, maxAge: undefined, sortOrder: 3 }),
];
