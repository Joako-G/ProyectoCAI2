import type { Category } from '../types/category';

export const NO_DISCIPLINE_LABEL = 'Sin disciplina';
export const STATUS_LABEL = { active: 'Activa', inactive: 'Inactiva' } as const;

/**
 * The age range in the words the secretaries use: "de 12 a 13 años", or "desde 18 años" when it has no top.
 * A single-year category reads "13 años" instead of "de 13 a 13 años".
 */
export function rangeLabel({ minAge, maxAge }: Pick<Category, 'minAge' | 'maxAge'>): string {
  if (maxAge === undefined) return `desde ${minAge} años`;
  if (maxAge === minAge) return `${minAge} años`;
  return `de ${minAge} a ${maxAge} años`;
}

/** The order a new category gets by default: after the last one, so it lands at the end of the list. */
export function nextSortOrder(categories: readonly Category[]): number {
  return categories.reduce((highest, { sortOrder }) => Math.max(highest, sortOrder + 1), 0);
}
