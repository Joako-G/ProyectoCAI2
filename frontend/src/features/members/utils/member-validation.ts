import type { Category } from '../../categories/types/category';
import type { DisciplineCategories, Member, MemberInput } from '../types/member';
import {
  ADULT_AGE,
  CATEGORY_MISMATCH_MESSAGE,
  UNDER_MIN_AGE_MESSAGE,
  categoriesOf,
  categoryCoversAge,
  categoryErrorField,
  isBelowMinimumAge,
} from './member-category';
import { isValidEmail, normalizePhone } from '../../../utils/contact-format';
import { calculateAge } from './member-format';

// Mirrors backend/src/modules/members/member.validation.ts. Keep both in sync: the backend stays the
// source of truth, this only gives early feedback. Messages are UI copy (Spanish).

export const MAX_NAME_LENGTH = 60;
export const MAX_EMAIL_LENGTH = 120;

/** Form state: every input is a string; a discipline with no category has no entry in `disciplineCategories`. */
export interface MemberFormValues {
  firstName: string;
  lastName: string;
  dni: string;
  birthDate: string;
  memberSince: string;
  whatsapp: string;
  email: string;
  guardianName: string;
  guardianContact: string;
  disciplineIds: string[];
  disciplineCategories: DisciplineCategories;
}

/** Field errors keyed like the backend `fieldErrors` (`guardian.name`, `guardian.contact`, ...). */
export type FieldErrors = Record<string, string>;

export interface ValidationResult {
  errors: FieldErrors;
  /** Present only when there are no errors. */
  input?: MemberInput;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const WHATSAPP_MESSAGE = 'Ingresá el WhatsApp con 10 dígitos, sin 0 ni 15 (ej.: 3884605498).';
export const GUARDIAN_CONTACT_MESSAGE = 'Ingresá el contacto del tutor con 10 dígitos, sin 0 ni 15 (ej.: 3884605498).';

function isRealDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function normalizeDni(value: string): string | undefined {
  const digits = value.replace(/[.\s]/g, '');
  return /^\d{7,8}$/.test(digits) ? digits : undefined;
}

/** Age on `today`, or `undefined` while the birth date is empty, invalid or in the future. */
export function ageFromBirthDate(birthDate: string, today: string): number | undefined {
  return isRealDate(birthDate) && birthDate <= today ? calculateAge(birthDate, today) : undefined;
}

/** Whether the person is under 18 on `today`. An empty or invalid birth date is not a minor. */
export function isMinorOn(birthDate: string, today: string): boolean {
  return isRealDate(birthDate) && calculateAge(birthDate, today) < ADULT_AGE;
}

export function emptyMemberForm(today: string): MemberFormValues {
  return {
    firstName: '',
    lastName: '',
    dni: '',
    birthDate: '',
    memberSince: today,
    whatsapp: '',
    email: '',
    guardianName: '',
    guardianContact: '',
    disciplineIds: [],
    disciplineCategories: {},
  };
}

export function memberToFormValues(member: Member): MemberFormValues {
  return {
    firstName: member.firstName,
    lastName: member.lastName,
    dni: member.dni,
    birthDate: member.birthDate ?? '',
    memberSince: member.memberSince,
    whatsapp: member.whatsapp,
    email: member.email ?? '',
    guardianName: member.guardian?.name ?? '',
    guardianContact: member.guardian?.contact ?? '',
    disciplineIds: [...member.disciplineIds],
    disciplineCategories: { ...member.disciplineCategories },
  };
}

/** `categories` is the club's list, as Configuración holds it; the backend checks it again and decides. */
export function validateMemberForm(values: MemberFormValues, today: string, categories: readonly Category[]): ValidationResult {
  const errors: FieldErrors = {};

  const firstName = values.firstName.trim();
  if (!firstName) errors.firstName = 'Ingresá el nombre.';
  else if (firstName.length > MAX_NAME_LENGTH) errors.firstName = `El nombre admite hasta ${MAX_NAME_LENGTH} caracteres.`;
  const lastName = values.lastName.trim();
  if (!lastName) errors.lastName = 'Ingresá el apellido.';
  else if (lastName.length > MAX_NAME_LENGTH) errors.lastName = `El apellido admite hasta ${MAX_NAME_LENGTH} caracteres.`;

  const dni = normalizeDni(values.dni.trim());
  if (!dni) errors.dni = 'El DNI debe tener 7 u 8 dígitos.';

  const whatsapp = normalizePhone(values.whatsapp.trim());
  if (!whatsapp) errors.whatsapp = WHATSAPP_MESSAGE;

  // Optional while the club loads members whose date nobody has: left empty it is unknown, so the minimum age, the
  // category-to-age check and the guardian rule below are skipped and the chosen categories stand. A date that is
  // typed is checked exactly as before, and filling it in later restores every rule for that member.
  const birthDate = values.birthDate.trim();
  const birthDateGiven = birthDate !== '';
  const birthDateValid = birthDateGiven && isRealDate(birthDate);
  if (birthDateGiven && !birthDateValid) errors.birthDate = 'Ingresá una fecha de nacimiento válida.';
  else if (birthDateValid) {
    if (birthDate > today) errors.birthDate = 'La fecha de nacimiento no puede ser futura.';
    else {
      const age = calculateAge(birthDate, today);
      if (isBelowMinimumAge(age)) errors.birthDate = UNDER_MIN_AGE_MESSAGE;
      else {
        for (const id of values.disciplineIds) {
          // Only when the range is known: a name the discipline no longer has gives none to check against.
          const chosen = categoriesOf(id, categories).find(({ name }) => name === values.disciplineCategories[id]);
          if (chosen && !categoryCoversAge(chosen, age)) errors[categoryErrorField(id)] = CATEGORY_MISMATCH_MESSAGE;
        }
      }
    }
  }

  const memberSince = values.memberSince.trim();
  if (!isRealDate(memberSince)) errors.memberSince = 'Ingresá una fecha de alta válida.';
  else if (memberSince > today) errors.memberSince = 'La fecha de alta no puede ser futura.';
  else if (birthDateValid && memberSince < birthDate) {
    errors.memberSince = 'La fecha de alta no puede ser anterior al nacimiento.';
  }

  const email = values.email.trim();
  if (email && (email.length > MAX_EMAIL_LENGTH || !isValidEmail(email))) errors.email = 'Ingresá un email válido.';

  const { disciplineIds } = values;
  if (disciplineIds.length === 0) errors.disciplineIds = 'Elegí al menos una disciplina.';
  else if (new Set(disciplineIds).size !== disciplineIds.length) errors.disciplineIds = 'No repitas disciplinas.';

  // Guardian data only applies to minors; for an adult it is ignored and cleared on save.
  let guardian: MemberInput['guardian'];
  if (birthDateValid && isMinorOn(birthDate, today)) {
    const name = values.guardianName.trim();
    if (!name) errors['guardian.name'] = 'Ingresá el nombre del tutor.';
    else if (name.length > MAX_NAME_LENGTH) errors['guardian.name'] = `El nombre del tutor admite hasta ${MAX_NAME_LENGTH} caracteres.`;
    const contact = normalizePhone(values.guardianContact.trim());
    if (!contact) errors['guardian.contact'] = GUARDIAN_CONTACT_MESSAGE;
    if (name && name.length <= MAX_NAME_LENGTH && contact) guardian = { name, contact };
  }

  if (Object.keys(errors).length > 0) return { errors };

  return {
    errors,
    input: {
      firstName,
      lastName,
      dni: dni!,
      ...(birthDateGiven && { birthDate }),
      memberSince,
      whatsapp: whatsapp!,
      disciplineIds: [...disciplineIds],
      disciplineCategories: Object.fromEntries(disciplineIds.flatMap((id) => (values.disciplineCategories[id] ? [[id, values.disciplineCategories[id]]] : []))),
      ...(email && { email }),
      ...(guardian && { guardian }),
    },
  };
}
