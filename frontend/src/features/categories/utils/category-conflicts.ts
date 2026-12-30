import type { Category } from '../types/category';

// Mirrors the checks of backend/src/modules/members/age-category.service.ts, which decides: within one discipline a
// name is used once, and an age belongs to one active category at most.

type Range = Pick<Category, 'disciplineId' | 'minAge' | 'maxAge'>;

function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
}

/** Whether a category of the discipline, retired ones included, already has this name (case and accents aside). */
export function nameTakenIn(disciplineId: string, name: string, others: readonly Category[]): boolean {
  return others.some((other) => other.disciplineId === disciplineId && fold(other.name) === fold(name));
}

/** The active category of the same discipline that shares an age with the range. Both ends count: 4-6 and 6-9 share the 6. */
export function overlappingCategory(range: Range, others: readonly Category[]): Category | undefined {
  if (range.disciplineId === undefined) return undefined;
  const top = range.maxAge ?? Infinity;
  return others.find((other) =>
    other.status === 'active' && other.disciplineId === range.disciplineId && other.minAge <= top && range.minAge <= (other.maxAge ?? Infinity));
}
