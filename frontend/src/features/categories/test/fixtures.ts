import type { Category } from '../types/category';

/** A federation category as the API returns it; override only what the test is about. */
export function buildCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: 'cat-1',
    name: 'U13',
    minAge: 12,
    maxAge: 13,
    sortOrder: 0,
    status: 'active',
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}
