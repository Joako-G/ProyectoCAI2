import type { CategoryRef } from './category-lookup.js';

// The youngest the club accepts. Unlike the categories, this is the club's own floor and not the federation's,
// so it stays in code; `age-category.validation.ts` holds every category to it.
export const MIN_MEMBER_AGE = 2;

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

/** Whether a member of this age may hold this category. An absent `maxAge` has no upper bound. */
export function categoryCoversAge(category: Pick<CategoryRef, 'minAge' | 'maxAge'>, age: number): boolean {
  return age >= category.minAge && (category.maxAge === undefined || age <= category.maxAge);
}

/**
 * The names a member of this age may have, in the order the categories were given (the secretary's own order).
 * Under the club's minimum age none, whatever the table says. Ranges may overlap, so more than one is normal:
 * the retired rule had a 65-year-old choose between `Mayor` and `Vitalicia`, and this reproduces that from rows.
 */
export function allowedCategoriesForAge(age: number, categories: readonly CategoryRef[]): string[] {
  if (isBelowMinimumAge(age)) return [];
  return categories.filter((category) => category.status === 'active' && categoryCoversAge(category, age)).map((category) => category.name);
}
