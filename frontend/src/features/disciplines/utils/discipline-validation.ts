import type { FieldErrors } from '../../members/utils/member-validation';
import { hasMoneySeparator, MAX_MONEY, MONEY_SEPARATOR_MESSAGE } from '../../../utils/input-limits';
import type { Discipline, DisciplineInput } from '../types/discipline';

// Mirrors backend/src/modules/disciplines (validation and staffing). Keep both in sync: the backend stays
// the source of truth, this only gives early feedback. Messages are UI copy (Spanish).

export const MAX_NAME_LENGTH = 80;
export const DEFAULT_TRIAL_CLASS_LIMIT = 2;
/** Same bound as the backend: a person tries a discipline a couple of times before joining. */
export const MAX_TRIAL_CLASS_LIMIT = 10;

/** Form state: the teacher accounts picked for the discipline and which of them is in charge. */
export interface DisciplineFormValues {
  name: string;
  teacherIds: string[];
  /** Empty while nobody is in charge. */
  leadId: string;
  /** Whole pesos as typed; empty means no price is set. */
  trialClassPrice: string;
  trialClassLimit: string;
}

export interface DisciplineValidationResult {
  errors: FieldErrors;
  /** Present only when there are no errors. */
  input?: DisciplineInput;
}

export function emptyDisciplineForm(): DisciplineFormValues {
  return { name: '', teacherIds: [], leadId: '', trialClassPrice: '', trialClassLimit: String(DEFAULT_TRIAL_CLASS_LIMIT) };
}

/** A discipline whose teachers were typed in before teachers were accounts starts with nobody picked. */
export function disciplineToFormValues(discipline: Discipline): DisciplineFormValues {
  return {
    name: discipline.name,
    teacherIds: [...discipline.teacherIds],
    leadId: discipline.leadTeacherId ?? '',
    trialClassPrice: discipline.trialClassPrice === undefined ? '' : String(discipline.trialClassPrice),
    trialClassLimit: String(discipline.trialClassLimit),
  };
}

/** An empty price means none is set (`null`); `undefined` means the text is not a valid price. */
function parsePrice(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return undefined;
  const price = Number(trimmed);
  return price >= 1 && price <= MAX_MONEY ? price : undefined;
}

export function validateDisciplineForm(values: DisciplineFormValues): DisciplineValidationResult {
  const name = values.name.trim();
  const errors: FieldErrors = {};

  if (!name) errors.name = 'Ingresá el nombre de la disciplina.';
  else if (name.length > MAX_NAME_LENGTH) errors.name = `El nombre no puede superar los ${MAX_NAME_LENGTH} caracteres.`;

  if (values.teacherIds.length === 0) errors.teachers = 'Elegí al menos un profesor.';
  else if (!values.teacherIds.includes(values.leadId)) errors.leadTeacher = 'Elegí qué profesor está a cargo.';

  const trialClassPrice = parsePrice(values.trialClassPrice);
  if (trialClassPrice === undefined) {
    errors.trialClassPrice = hasMoneySeparator(values.trialClassPrice) ? MONEY_SEPARATOR_MESSAGE : 'Ingresá el precio en pesos enteros, mayor a cero.';
  }

  const limitText = values.trialClassLimit.trim();
  const trialClassLimit = /^\d+$/.test(limitText) ? Number(limitText) : NaN;
  if (!(trialClassLimit >= 1 && trialClassLimit <= MAX_TRIAL_CLASS_LIMIT)) {
    errors.trialClassLimit = `Ingresá una cantidad entera de 1 a ${MAX_TRIAL_CLASS_LIMIT}.`;
  }

  return Object.keys(errors).length > 0
    ? { errors }
    : {
        errors,
        input: { name, teacherIds: [...values.teacherIds], leadTeacherId: values.leadId, trialClassPrice: trialClassPrice!, trialClassLimit },
      };
}
