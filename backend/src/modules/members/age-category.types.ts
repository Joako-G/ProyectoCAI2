export type AgeCategoryStatus = 'active' | 'inactive';

/**
 * A member category as the secretary defines it: a name and the age range it covers. The basketball federation hands
 * these down and changes them on its own schedule (`odd/tasks/configuracion-categorias.md`), so they are rows, not code.
 */
export interface AgeCategoryInput {
  name: string;
  minAge: number;
  /** Absent means no upper bound, the shape the retired `Mayor 18+` had. */
  maxAge?: number;
  /** The order the secretary wants them listed and offered in. */
  sortOrder: number;
}

export interface AgeCategory extends AgeCategoryInput {
  id: string;
  status: AgeCategoryStatus;
  /** ISO instant. */
  createdAt?: string;
  /** Club-calendar date (YYYY-MM-DD), like the other deactivation dates. */
  deactivatedAt?: string;
}

export interface AgeCategoryListQuery {
  status?: AgeCategoryStatus;
}

/** Whether a member of this age may hold this category. An absent `maxAge` has no upper bound. */
export function coversAge(category: AgeCategoryInput, age: number): boolean {
  return age >= category.minAge && (category.maxAge === undefined || age <= category.maxAge);
}
