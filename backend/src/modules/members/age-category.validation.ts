import { ValidationError } from '../../shared/errors.js';
import { MIN_MEMBER_AGE } from './member.age-category.js';
import type { AgeCategoryInput } from './age-category.types.js';

export const MAX_CATEGORY_NAME_LENGTH = 40;
// The oldest age a category may name. Well past the club's reality; it only stops a typo like 1300.
export const MAX_CATEGORY_AGE = 120;

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isWholeBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/**
 * Checks one category the secretary submitted. It never looks at anything else stored: that the discipline exists, that
 * the name is free in it and that no other of its categories covers the same ages are the service's checks.
 */
export function validateAgeCategoryInput(raw: unknown): AgeCategoryInput {
  const errors: Record<string, string> = {};
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;

  const disciplineId = text(input.disciplineId);
  if (!disciplineId) errors.disciplineId = 'Discipline is required';

  const name = text(input.name);
  if (!name) errors.name = 'Name is required';
  else if (name.length > MAX_CATEGORY_NAME_LENGTH) errors.name = `Name must be at most ${MAX_CATEGORY_NAME_LENGTH} characters`;

  const { minAge, maxAge, sortOrder = 0 } = input;
  if (!isWholeBetween(minAge, MIN_MEMBER_AGE, MAX_CATEGORY_AGE)) {
    errors.minAge = `The lowest age must be a whole number between ${MIN_MEMBER_AGE} and ${MAX_CATEGORY_AGE}`;
  }

  // Absent or null means "no upper bound": a cleared form field sends null, a form that never had one sends nothing.
  const hasMaxAge = maxAge !== undefined && maxAge !== null;
  if (hasMaxAge && !isWholeBetween(maxAge, MIN_MEMBER_AGE, MAX_CATEGORY_AGE)) {
    errors.maxAge = `The highest age must be a whole number between ${MIN_MEMBER_AGE} and ${MAX_CATEGORY_AGE}`;
  } else if (hasMaxAge && errors.minAge === undefined && (maxAge as number) < (minAge as number)) {
    errors.maxAge = 'The highest age cannot be lower than the lowest age';
  }

  if (!isWholeBetween(sortOrder, 0, Number.MAX_SAFE_INTEGER)) errors.sortOrder = 'The order must be a whole number of zero or more';

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return {
    disciplineId,
    name,
    minAge: minAge as number,
    ...(hasMaxAge ? { maxAge: maxAge as number } : {}),
    sortOrder: sortOrder as number,
  };
}
