import type { Category } from '../../categories/types/category';

// The club's minimum age, which is a club rule and not a federation one, so it stays here. The categories
// themselves are rows the secretaries manage in Configuración (backend migration 209): nothing about their
// names or ranges is hardcoded any more. This mirrors backend/src/modules/members/member.age-category.ts;
// the backend stays the source of truth, this only gives early feedback.
export const MIN_MEMBER_AGE = 2;
/**
 * Legal majority, which decides who needs a guardian on file (RNF-09). It is not a category threshold and it did
 * not go with them: the federation does not get to say when a member stops needing a guardian.
 */
export const ADULT_AGE = 18;

export const UNDER_MIN_AGE_MESSAGE = `El socio debe tener al menos ${MIN_MEMBER_AGE} años.`;
export const CATEGORY_MISMATCH_MESSAGE = 'La categoría no corresponde a la edad.';
export const NO_CATEGORIES_MESSAGE = 'Todavía no hay categorías cargadas. Cargalas en Configuración para poder dar de alta un socio.';

/** Whether a person of this age is younger than the club accepts. */
export function isBelowMinimumAge(age: number): boolean {
  return age < MIN_MEMBER_AGE;
}

/** Whether the age falls inside the category's range; a category with no top is open-ended. */
export function categoryCoversAge({ minAge, maxAge }: Pick<Category, 'minAge' | 'maxAge'>, age: number): boolean {
  return age >= minAge && (maxAge === undefined || age <= maxAge);
}

/**
 * The names a member of this age may be given, in the order the categories come in. Ranges may overlap, so
 * more than one can fit; under the club's minimum age none does, whatever the federation sent.
 */
export function allowedCategoriesForAge(age: number, categories: readonly Category[]): string[] {
  if (isBelowMinimumAge(age)) return [];
  return categories.filter((category) => category.status === 'active' && categoryCoversAge(category, age)).map(({ name }) => name);
}

/**
 * What the form offers: the active categories, plus the one the member already holds when it was retired, so
 * editing a phone number never silently drops their category. Order follows the list the server sent.
 */
export function categoryOptionsFor(categories: readonly Category[], held: string): Category[] {
  return categories.filter((category) => category.status === 'active' || category.name === held);
}
