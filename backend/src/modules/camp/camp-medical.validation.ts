import { ValidationError } from '../../shared/errors.js';
import { MAX_NAME_LENGTH } from '../members/member.validation.js';
import type { CampMedicalInput } from './camp-medical.types.js';

export const MAX_BLOOD_TYPE_LENGTH = 20;
export const MAX_MEDICAL_TEXT_LENGTH = 1000;

// Each yes or no answer with the field that says which one, when it has one.
const ANSWERS = [
  ['allergic', 'allergyDetail'],
  ['asthmatic', undefined],
  ['epileptic', undefined],
  ['heartCondition', 'heartConditionDetail'],
  ['jointBoneCondition', 'jointBoneConditionDetail'],
  ['eatingDisorder', 'eatingDisorderDetail'],
  ['takesMedication', 'medicationDetail'],
] as const;

/** Validates the body of `PUT /enrollments/:id/medical`. No message ever repeats a value. */
export function parseMedicalRecord(body: unknown): CampMedicalInput {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new ValidationError({ body: 'Must be a JSON object' });
  }
  const record = body as Record<string, unknown>;
  const errors: Record<string, string> = {};

  const bounded = (field: string, max: number): string => {
    const value = record[field];
    const result = typeof value === 'string' ? value.trim() : '';
    if (result.length > max) errors[field] = `Must be at most ${max} characters`;
    return result;
  };

  const answers: Record<string, boolean | string> = {};
  for (const [answer, detail] of ANSWERS) {
    const value = record[answer];
    if (typeof value !== 'boolean') errors[answer] = 'Must be true or false';
    answers[answer] = value === true;
    if (!detail) continue;
    const which = value === true ? bounded(detail, MAX_MEDICAL_TEXT_LENGTH) : '';
    if (value === true && which === '') errors[detail] = 'Required when the answer is yes';
    answers[detail] = which;
  }

  const bloodType = bounded('bloodType', MAX_BLOOD_TYPE_LENGTH);
  const healthRecommendations = bounded('healthRecommendations', MAX_MEDICAL_TEXT_LENGTH);
  const signedBy = bounded('signedBy', MAX_NAME_LENGTH * 2);
  if (signedBy === '') errors.signedBy = 'Required';

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return { ...(answers as unknown as CampMedicalInput), bloodType, healthRecommendations, signedBy };
}

/** The purge cannot be undone, so the request has to say so. */
export function assertPurgeConfirmed(raw: unknown): void {
  if ((raw as { confirm?: unknown } | null | undefined)?.confirm !== true) {
    throw new ValidationError({ confirm: 'Must be true to delete the medical records' });
  }
}
