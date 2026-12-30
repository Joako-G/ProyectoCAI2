export type AgeCategoryStatus = 'active' | 'inactive';

/**
 * A category as the secretary defines it: the discipline it belongs to, a name and the age range it covers. The
 * federations change them on their own schedule, so they are rows, not code. Each discipline manages its own
 * (`odd/tasks/discipline-categories.md`).
 */
export interface AgeCategoryInput {
  disciplineId: string;
  name: string;
  minAge: number;
  /** Absent means no upper bound, the shape the retired `Mayor 18+` had. */
  maxAge?: number;
  /** The order the secretary wants them listed and offered in. */
  sortOrder: number;
}

export interface AgeCategory extends Omit<AgeCategoryInput, 'disciplineId'> {
  id: string;
  /** Absent only on a category loaded before categories had a discipline (migration 217); it is never offered. */
  disciplineId?: string;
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
export function coversAge(category: Pick<AgeCategoryInput, 'minAge' | 'maxAge'>, age: number): boolean {
  return age >= category.minAge && (category.maxAge === undefined || age <= category.maxAge);
}

/** Whether some age falls in both ranges. Both ends are included, so "4 to 6" and "6 to 9" share the age of 6. */
export function rangesOverlap(a: Pick<AgeCategoryInput, 'minAge' | 'maxAge'>, b: Pick<AgeCategoryInput, 'minAge' | 'maxAge'>): boolean {
  return coversAge(a, Math.max(a.minAge, b.minAge)) && coversAge(b, Math.max(a.minAge, b.minAge));
}
