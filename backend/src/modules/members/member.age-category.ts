import type { MemberCategory } from './member.types.js';

// Owner decision: the age range of every category. Mirrors
// frontend/src/features/members/utils/member-category.ts; keep both in sync.
export const MIN_MEMBER_AGE = 2;
export const CADETE_MIN_AGE = 13;
export const ADULT_AGE = 18;
export const VITALICIA_MIN_AGE = 65;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Full years between `birthDate` and `today` (both `YYYY-MM-DD`). A Feb 29 birthday counts as Mar 1 in non-leap years. */
export function ageOn(birthDate: string, today: string): number {
  const [birthYear, birthMonthDay] = [Number(birthDate.slice(0, 4)), birthDate.slice(5)];
  const year = Number(today.slice(0, 4));
  const observed = birthMonthDay === '02-29' && !isLeapYear(year) ? '03-01' : birthMonthDay;
  return year - birthYear - (today.slice(5) < observed ? 1 : 0);
}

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
