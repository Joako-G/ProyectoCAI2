// Mirrors the backend response shape (backend/src/modules/members/age-category.types.ts).
export type CategoryStatus = 'active' | 'inactive';
export type CategoryStatusFilter = CategoryStatus | 'all';

/** Data sent on create and update (the backend replaces every field on update). */
export interface CategoryInput {
  name: string;
  /** Youngest age the category takes, in years. */
  minAge: number;
  /** Oldest age it takes; `null` means open-ended, as in "18 and over". */
  maxAge: number | null;
  /** Where it sits in the list the secretaries see; equal values fall back to the name. */
  sortOrder: number;
}

export interface Category {
  id: string;
  name: string;
  minAge: number;
  /** Absent when the category is open-ended. */
  maxAge?: number;
  sortOrder: number;
  status: CategoryStatus;
  createdAt?: string;
  /** Club-calendar date (`YYYY-MM-DD`) of the deactivation. */
  deactivatedAt?: string;
}
