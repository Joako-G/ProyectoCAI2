import type { Category } from '../../categories/types/category';
import type { DisciplineCategories } from '../types/member';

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
export const CATEGORY_CHANGED_MESSAGE = 'Las categorías cambiaron y esta ya no se puede asignar. Volvé a abrir el formulario para ver las actuales.';

const CATEGORY_FIELD = 'disciplineCategories.';

/** The key of a category's error, in the form and in the backend's `fieldErrors`. */
export function categoryErrorField(disciplineId: string): string {
  return `${CATEGORY_FIELD}${disciplineId}`;
}

export function isCategoryErrorField(field: string): boolean {
  return field.startsWith(CATEGORY_FIELD);
}

/**
 * The backend's category errors in Spanish. The form never sends a category it knows to be wrong, so they all mean the
 * same: someone changed the categories after this form loaded them.
 */
export function localizeCategoryErrors(fieldErrors: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(fieldErrors).map(([field, message]) => [field, isCategoryErrorField(field) ? CATEGORY_CHANGED_MESSAGE : message]));
}

/** The categories of one discipline, in the order they come. */
export function categoriesOf(disciplineId: string, categories: readonly Category[]): Category[] {
  return categories.filter((category) => category.disciplineId === disciplineId);
}

/** Whether a person of this age is younger than the club accepts. */
export function isBelowMinimumAge(age: number): boolean {
  return age < MIN_MEMBER_AGE;
}

/** Whether the age falls inside the category's range; a category with no top is open-ended. */
export function categoryCoversAge({ minAge, maxAge }: Pick<Category, 'minAge' | 'maxAge'>, age: number): boolean {
  return age >= minAge && (maxAge === undefined || age <= maxAge);
}

/** What the category of a discipline is settled from. */
interface CategoryContext {
  /** Undefined while the birth date is unknown. */
  age: number | undefined;
  categories: readonly Category[];
  /** What the stored member holds; empty for a new one. */
  held: DisciplineCategories;
}

/** Whether a member may go on with this category: one on offer that covers the age, or the one they hold unless its range no longer does. */
function stands(name: string, own: readonly Category[], heldHere: string | undefined, age: number | undefined): boolean {
  const found = own.find((category) => category.name === name);
  if (name !== heldHere && found?.status !== 'active') return false;
  return found === undefined || age === undefined || (!isBelowMinimumAge(age) && categoryCoversAge(found, age));
}

/** The active category of the discipline that covers the age: one at most, because their ranges never overlap. */
function categoryForAge(own: readonly Category[], age: number | undefined): string | undefined {
  if (age === undefined || isBelowMinimumAge(age)) return undefined;
  return own.find((category) => category.status === 'active' && categoryCoversAge(category, age))?.name;
}

/**
 * The category of each chosen discipline: the one already chosen while it stands, then the one the member holds, then
 * the one that covers their age. A discipline where none does is left out, which means no category.
 */
export function settleCategories(disciplineIds: readonly string[], chosen: DisciplineCategories, { age, categories, held }: CategoryContext): DisciplineCategories {
  const settled: DisciplineCategories = {};
  for (const id of disciplineIds) {
    const own = categoriesOf(id, categories);
    const kept = [chosen[id], held[id]].find((name) => name !== undefined && stands(name, own, held[id], age));
    const category = kept ?? categoryForAge(own, age);
    if (category !== undefined) settled[id] = category;
  }
  return settled;
}

/**
 * What the form offers of a discipline's categories: the active ones, plus the one the member already holds there when
 * it was retired, so editing a phone number never silently drops their category. Order follows the list the server sent.
 */
export function categoryOptionsFor(categories: readonly Category[], held: string | undefined): Category[] {
  return categories.filter((category) => category.status === 'active' || category.name === held);
}
