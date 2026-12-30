import type { FieldErrors } from '../../members/utils/member-validation';
import type { Category, CategoryInput } from '../types/category';
import { rangeLabel } from './category-labels';
import { nameTakenIn, overlappingCategory } from './category-conflicts';

// Mirrors backend/src/modules/members/age-category.validation.ts. Keep both in sync: the backend stays the
// source of truth, this only gives early feedback. Messages are UI copy (Spanish).

export const MAX_NAME_LENGTH = 40;
/** Same bound as the backend: a range beyond this is a typo, not a category. */
export const MAX_AGE = 120;

/** Form state: every field as typed, so a half-written range never becomes a number behind the user's back. */
export interface CategoryFormValues {
  /** Empty until the secretary picks one. */
  disciplineId: string;
  name: string;
  minAge: string;
  /** Empty means open-ended, as in "18 and over". */
  maxAge: string;
  sortOrder: string;
}

export interface CategoryValidationResult {
  errors: FieldErrors;
  /** Present only when there are no errors. */
  input?: CategoryInput;
}

export function emptyCategoryForm(nextSortOrder = 0): CategoryFormValues {
  return { disciplineId: '', name: '', minAge: '', maxAge: '', sortOrder: String(nextSortOrder) };
}

export function categoryToFormValues(category: Category): CategoryFormValues {
  return {
    disciplineId: category.disciplineId ?? '',
    name: category.name,
    minAge: String(category.minAge),
    maxAge: category.maxAge === undefined ? '' : String(category.maxAge),
    sortOrder: String(category.sortOrder),
  };
}

/** `undefined` when the text is not a whole number in range; whole numbers only, an age is not a decimal. */
function parseAge(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const age = Number(trimmed);
  return age <= MAX_AGE ? age : undefined;
}

/** `others` are the categories already stored, without the one being edited: names and ages are compared within a discipline. */
export function validateCategoryForm(values: CategoryFormValues, others: readonly Category[], status: Category['status'] = 'active'): CategoryValidationResult {
  const errors: FieldErrors = {};

  const { disciplineId } = values;
  if (!disciplineId) errors.disciplineId = 'Elegí a qué disciplina pertenece.';

  const name = values.name.trim();
  if (!name) errors.name = 'Ingresá el nombre de la categoría.';
  else if (name.length > MAX_NAME_LENGTH) errors.name = `El nombre no puede superar los ${MAX_NAME_LENGTH} caracteres.`;
  else if (nameTakenIn(disciplineId, name, others)) errors.name = 'Esa disciplina ya tiene una categoría con ese nombre.';

  const minAge = parseAge(values.minAge);
  if (minAge === undefined) errors.minAge = `Ingresá la edad mínima en años, de 0 a ${MAX_AGE}.`;

  const maxAgeText = values.maxAge.trim();
  const maxAge = maxAgeText ? parseAge(maxAgeText) : null;
  if (maxAge === undefined) errors.maxAge = `Ingresá la edad máxima en años, de 0 a ${MAX_AGE}, o dejala vacía si no tiene tope.`;

  // Only when both are readable: "de 13 a 5 años" is the mistake worth naming, and it needs both numbers.
  if (minAge !== undefined && maxAge !== undefined && maxAge !== null && maxAge < minAge) {
    errors.maxAge = 'La edad máxima no puede ser menor que la mínima.';
  }

  // A retired category covers nobody new, so its ages may repeat the ones of the category that replaced it.
  if (status === 'active' && disciplineId && minAge !== undefined && maxAge !== undefined && !errors.maxAge) {
    const taken = overlappingCategory({ disciplineId, minAge, maxAge: maxAge ?? undefined }, others);
    if (taken) errors.minAge = `Estas edades se repiten con ${taken.name} (${rangeLabel(taken)}), de la misma disciplina.`;
  }

  const sortOrder = parseAge(values.sortOrder);
  if (sortOrder === undefined) errors.sortOrder = 'Ingresá un orden, un número entero de 0 en adelante.';

  if (Object.keys(errors).length > 0) return { errors };
  return { errors, input: { disciplineId, name, minAge: minAge!, maxAge: maxAge!, sortOrder: sortOrder! } };
}
