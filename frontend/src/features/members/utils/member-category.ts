import type { MemberCategory } from '../types/member';

// Owner decision: the age range of every category. Mirrors backend/src/modules/members/member.age-category.ts;
// keep both in sync. The backend stays the source of truth, this only gives early feedback.
export const MIN_MEMBER_AGE = 2;
export const CADETE_MIN_AGE = 13;
export const ADULT_AGE = 18;
export const VITALICIA_MIN_AGE = 65;

export const UNDER_MIN_AGE_MESSAGE = `El socio debe tener al menos ${MIN_MEMBER_AGE} años.`;
export const CATEGORY_MISMATCH_MESSAGE = 'La categoría no corresponde a la edad.';

/** Whether a person of this age is younger than the club accepts. */
export function isBelowMinimumAge(age: number): boolean {
  return age < MIN_MEMBER_AGE;
}

/** The categories a member of this age may have. A 65+ member may be Mayor or Vitalicia; under the minimum age none. */
export function allowedCategoriesForAge(age: number): MemberCategory[] {
  if (isBelowMinimumAge(age)) return [];
  if (age < CADETE_MIN_AGE) return ['Infantil'];
  if (age < ADULT_AGE) return ['Cadete'];
  return age >= VITALICIA_MIN_AGE ? ['Mayor', 'Vitalicia'] : ['Mayor'];
}
