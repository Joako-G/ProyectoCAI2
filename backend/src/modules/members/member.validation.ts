import { isValidEmailFormat } from '../../shared/email.js';
import { ValidationError } from '../../shared/errors.js';
import type { CategoryRef } from './category-lookup.js';
import type { DisciplineRef } from './discipline-lookup.js';
import { validateConsentInput } from './member.consent.js';
import { MIN_MEMBER_AGE, ageOn, allowedCategoriesForAge, categoryCoversAge, isBelowMinimumAge } from './member.age-category.js';
import type { Guardian, MemberCategory, MemberInput } from './member.types.js';

export const MAX_CATEGORY_LENGTH = 40;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
// The member form stops typing at the same lengths (frontend/src/features/members/utils/member-validation.ts).
export const MAX_NAME_LENGTH = 60;
export const MAX_EMAIL_LENGTH = 120;

function isRealDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isMinor(birthDate: string, today: string): boolean {
  const [birthYear, birthMonthDay] = [Number(birthDate.slice(0, 4)), birthDate.slice(5)];
  const eighteenthBirthday = `${birthYear + 18}-${birthMonthDay}`;
  return today < eighteenthBirthday;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() : undefined;
}

// Argentine national format: area code + number, exactly ten digits, with no trunk 0, no 15 and no +54.
// Spaces, dashes and parentheses are only separators and are dropped; the stored value is the compact ten digits.
export function normalizePhone(value: string): string | undefined {
  const compact = value.replace(/[\s\-()]/g, '');
  return /^\d{10}$/.test(compact) ? compact : undefined;
}

export function normalizeDni(value: string): string | undefined {
  const digits = value.replace(/[.\s]/g, '');
  return /^\d{7,8}$/.test(digits) ? digits : undefined;
}

export function validateMemberInput(raw: unknown, today: string): MemberInput {
  const errors: Record<string, string> = {};
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;

  const requiredName = (field: 'firstName' | 'lastName', label: string) => {
    const value = text(input[field]);
    if (!value) errors[field] = `${label} is required`;
    else if (value.length > MAX_NAME_LENGTH) errors[field] = `${label} must be at most ${MAX_NAME_LENGTH} characters`;
    return value ?? '';
  };
  const firstName = requiredName('firstName', 'First name');
  const lastName = requiredName('lastName', 'Last name');

  const dni = normalizeDni(text(input.dni) ?? '');
  if (!dni) errors.dni = 'DNI must have 7 or 8 digits';

  const whatsappRaw = text(input.whatsapp) ?? '';
  const whatsapp = normalizePhone(whatsappRaw);
  if (!whatsapp) errors.whatsapp = 'WhatsApp must have exactly 10 digits (area code + number, without 0, 15 or +54)';

  // Optional while the club loads members whose date nobody has (migration 207). Left out, it is unknown: the minimum
  // age, the category-to-age check and the guardian rule below are all skipped, so the categories are the ones the
  // secretary chose. A date that is sent is checked exactly as before, and filling it in later restores every rule.
  const birthDate = text(input.birthDate) ?? '';
  const birthDateGiven = birthDate !== '';
  const birthDateValid = birthDateGiven && isRealDate(birthDate);
  if (birthDateGiven && !birthDateValid) errors.birthDate = 'Birth date must be a valid date (YYYY-MM-DD)';
  else if (birthDateValid) {
    if (birthDate > today) errors.birthDate = 'Birth date cannot be in the future';
    else {
      const age = ageOn(birthDate, today);
      if (isBelowMinimumAge(age)) errors.birthDate = `Member must be at least ${MIN_MEMBER_AGE} years old`;
    }
  }

  const memberSince = text(input.memberSince) ?? '';
  if (!isRealDate(memberSince)) errors.memberSince = 'Member since must be a valid date (YYYY-MM-DD)';
  else if (memberSince > today) errors.memberSince = 'Member since cannot be in the future';
  else if (birthDateValid && memberSince < birthDate) errors.memberSince = 'Member since cannot be before the birth date';

  const emailRaw = text(input.email) ?? '';
  if (emailRaw && (emailRaw.length > MAX_EMAIL_LENGTH || !isValidEmailFormat(emailRaw))) errors.email = 'Email is not valid';

  const disciplineIds = validateDisciplineIds(input.disciplineIds, errors);
  const disciplineCategories = validateDisciplineCategories(input.disciplineCategories, disciplineIds, errors);

  const guardian = validateGuardian(input.guardian, birthDateValid && isMinor(birthDate, today), errors);

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);

  return {
    firstName,
    lastName,
    dni: dni!,
    ...(birthDateGiven && { birthDate }),
    memberSince,
    whatsapp: whatsapp!,
    disciplineIds,
    disciplineCategories,
    ...(emailRaw && { email: emailRaw }),
    ...(guardian && { guardian }),
  };
}

/**
 * Validates a registration: the member and its consent, reporting the field errors of both together. The seed and the
 * importer may leave the consent out (`consentOptional`); a consent they do carry is still checked.
 */
export function validateRegistration(
  raw: unknown,
  today: string,
  consentOptional: boolean,
  categories: readonly CategoryRef[],
): { input: MemberInput; consent?: ReturnType<typeof validateConsentInput> } {
  const errors: Record<string, string> = {};
  let input: MemberInput | undefined;
  let consent: ReturnType<typeof validateConsentInput> | undefined;
  const collect = (check: () => void) => {
    try {
      check();
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      Object.assign(errors, error.fieldErrors);
    }
  };
  collect(() => {
    input = validateMemberInput(raw, today);
  });
  // Collected like the fields above, not thrown on its own, so a registration with a bad category AND bad fields
  // reports all of them in one answer instead of making the secretary fix them in two rounds. Read from the body,
  // not from `input`: when another field fails there is no `input`, and the category is still worth reporting.
  const body = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const rawIds = Array.isArray(body.disciplineIds) ? body.disciplineIds.filter((id) => typeof id === 'string') : [];
  const rawCategories = validateDisciplineCategories(body.disciplineCategories, rawIds, {});
  if (Object.keys(rawCategories).length > 0) {
    const rawBirthDate = text(body.birthDate) ?? '';
    const known = rawBirthDate && isRealDate(rawBirthDate) && rawBirthDate <= today ? ageOn(rawBirthDate, today) : undefined;
    // Below the club's minimum age the birth date is the error worth reporting; adding "the category does not match
    // the age of 1 years" on top only buries it, which is how the union-based version behaved too.
    const age = known !== undefined && isBelowMinimumAge(known) ? undefined : known;
    collect(() => assertCategoriesAssignable(rawCategories, categories, age));
  }
  const rawConsent = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>).consent : undefined;
  if (!(consentOptional && rawConsent === undefined)) {
    collect(() => {
      consent = validateConsentInput(rawConsent, today);
    });
  }
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return { input: input!, ...(consent && { consent }) };
}

function validateGuardian(raw: unknown, required: boolean, errors: Record<string, string>): Guardian | undefined {
  const source = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const name = text(source.name) ?? '';
  const contactRaw = text(source.contact) ?? '';
  if (!required && !name && !contactRaw) return undefined;

  if (!name) errors['guardian.name'] = 'Guardian name is required';
  else if (name.length > MAX_NAME_LENGTH) errors['guardian.name'] = `Guardian name must be at most ${MAX_NAME_LENGTH} characters`;
  const contact = normalizePhone(contactRaw);
  if (!contact) errors['guardian.contact'] = 'Guardian contact must have exactly 10 digits (area code + number, without 0, 15 or +54)';
  return name && name.length <= MAX_NAME_LENGTH && contact ? { name, contact } : undefined;
}

function validateDisciplineIds(raw: unknown, errors: Record<string, string>): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    errors.disciplineIds = 'At least one discipline is required';
    return [];
  }
  const ids = raw.map(text);
  if (ids.some((id) => !id)) errors.disciplineIds = 'Disciplines must be a list of discipline ids';
  else if (new Set(ids).size !== ids.length) errors.disciplineIds = 'A discipline cannot be assigned more than once';
  return ids as string[];
}

/**
 * Only the shape: that each name is one its discipline has, is still offered and fits the age is checked against the
 * table by `assertCategoriesAssignable`. Kept in the order of the disciplines, so an equal value reads equal wherever
 * it comes from, and only for the member's own disciplines: a category means nothing without its discipline.
 */
function validateDisciplineCategories(raw: unknown, disciplineIds: readonly string[], errors: Record<string, string>): Record<string, MemberCategory> {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    errors.disciplineCategories = 'Categories must be an object of category names by discipline id';
    return {};
  }
  const source = raw as Record<string, unknown>;
  const result: Record<string, MemberCategory> = {};
  for (const id of disciplineIds) {
    if (!Object.hasOwn(source, id) || source[id] === null || source[id] === '') continue;
    const category = text(source[id]);
    if (!category) errors[categoryField(id)] = 'Category must be a name';
    else if (category.length > MAX_CATEGORY_LENGTH) errors[categoryField(id)] = `Category must be at most ${MAX_CATEGORY_LENGTH} characters`;
    else result[id] = category;
  }
  return result;
}

/** The key a category's error is reported under, dotted like the guardian's fields. */
function categoryField(disciplineId: string): string {
  return `disciplineCategories.${disciplineId}`;
}

/**
 * Each category must be one of its discipline's, and only one the member does not already hold there must still be
 * offered, so a category the federation retired stays on an edited member (the owner's decision: retiring never
 * rewrites a member). When the birth date is known the range must cover the age; a member with no birth date keeps
 * whatever the secretary chose, like every other age rule.
 *
 * Takes the categories rather than reading them, the way `assertDisciplinesAssignable` takes the disciplines: the
 * service does the lookup inside the same operation.
 */
export function assertCategoriesAssignable(
  disciplineCategories: Record<string, MemberCategory>,
  categories: readonly CategoryRef[],
  age?: number,
  alreadyHeld: Record<string, MemberCategory> = {},
): void {
  const errors: Record<string, string> = {};
  for (const [disciplineId, category] of Object.entries(disciplineCategories)) {
    const own = categories.filter((candidate) => candidate.disciplineId === disciplineId);
    const problem = categoryProblem(category, own, age, category === alreadyHeld[disciplineId]);
    if (problem) errors[categoryField(disciplineId)] = problem;
  }
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
}

/** Why a member of this age may not hold this category, given the categories of the discipline; nothing when they may. */
function categoryProblem(category: string, categories: readonly CategoryRef[], age: number | undefined, keeping: boolean): string | undefined {
  const found = categories.find((candidate) => candidate.name === category);

  // A member keeps a category the federation retired, and even one the discipline no longer has at all: editing their
  // phone number must never force a recategorisation. Only a NEW assignment is held to the table.
  if (!found && !keeping) {
    if (categories.length === 0) return 'The discipline has no categories yet: load them in Configuración';
    const offered = allowedCategoriesForAge(age ?? MIN_MEMBER_AGE, categories);
    return `Unknown category: ${category}${offered.length > 0 ? `. Available: ${offered.join(', ')}` : ''}`;
  }
  if (found && found.status !== 'active' && !keeping) return `Inactive categories cannot be newly assigned: ${category}`;
  // The age still has to fit whenever the range is known, so changing a birth date to one the stored category does
  // not cover is still rejected. A category no longer in the table has no range, so there is nothing to check.
  if (found && age !== undefined && !categoryCoversAge(found, age)) return `Category ${category} does not match the age of ${age} years`;
  return undefined;
}

// Every id must exist; only ids the member does not already have must be active, so a discipline
// deactivated after the assignment can stay on an edited member.
export function assertDisciplinesAssignable(
  ids: readonly string[],
  found: readonly DisciplineRef[],
  alreadyAssigned: readonly string[] = [],
): void {
  const byId = new Map(found.map((discipline) => [discipline.id, discipline]));
  const unknown = ids.filter((id) => !byId.has(id));
  if (unknown.length > 0) {
    throw new ValidationError({ disciplineIds: 'Unknown discipline: ' + unknown.join(', ') });
  }
  const inactive = ids.filter((id) => byId.get(id)!.status !== 'active' && !alreadyAssigned.includes(id));
  if (inactive.length > 0) {
    throw new ValidationError({
      disciplineIds: 'Inactive disciplines cannot be newly assigned: ' + inactive.join(', '),
    });
  }
}
