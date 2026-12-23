import type { CampMedicalInput, CampMedicalRecord } from '../types/medical';

// Mirrors backend/src/modules/camp/camp-medical.validation.ts. Messages are UI copy.

export const MAX_BLOOD_TYPE_LENGTH = 20;
export const MAX_MEDICAL_TEXT_LENGTH = 1000;
export const MAX_SIGNATURE_LENGTH = 120;

/** The yes or no questions of the paper form, each with the field that says which one, when it has one. */
export const MEDICAL_QUESTIONS = [
  { answer: 'allergic', label: '¿Es alérgico?', detail: 'allergyDetail', detailLabel: '¿A qué es alérgico?' },
  { answer: 'asthmatic', label: '¿Asmático?' },
  { answer: 'epileptic', label: '¿Epiléptico?' },
  { answer: 'heartCondition', label: '¿Problema cardíaco?', detail: 'heartConditionDetail', detailLabel: '¿Cuál problema cardíaco?' },
  { answer: 'jointBoneCondition', label: '¿Problema articular o de los huesos?', detail: 'jointBoneConditionDetail', detailLabel: '¿Cuál problema articular o de los huesos?' },
  { answer: 'eatingDisorder', label: '¿Trastorno en la alimentación?', detail: 'eatingDisorderDetail', detailLabel: '¿Cuál trastorno en la alimentación?' },
  { answer: 'takesMedication', label: '¿Toma medicación?', detail: 'medicationDetail', detailLabel: '¿Cuál medicación?' },
] as const;

type Question = (typeof MEDICAL_QUESTIONS)[number];
type AnswerField = Question['answer'];
type DetailField = Extract<Question, { detail: string }>['detail'];
type TextField = DetailField | 'bloodType' | 'healthRecommendations' | 'signedBy';

/** `null` while a question is unanswered: health data is never assumed. */
export type MedicalFormValues = Record<AnswerField, boolean | null> & Record<TextField, string>;
export type MedicalFormErrors = Partial<Record<AnswerField | TextField, string>>;

export function toMedicalFormValues(record?: CampMedicalRecord): MedicalFormValues {
  const values = {
    bloodType: record?.bloodType ?? '',
    healthRecommendations: record?.healthRecommendations ?? '',
    signedBy: record?.signedBy ?? '',
  } as MedicalFormValues;
  for (const question of MEDICAL_QUESTIONS) {
    values[question.answer] = record ? record[question.answer] : null;
    if ('detail' in question) values[question.detail] = record?.[question.detail] ?? '';
  }
  return values;
}

export function validateMedicalForm(values: MedicalFormValues): { errors: MedicalFormErrors; input?: CampMedicalInput } {
  const errors: MedicalFormErrors = {};
  const details = {} as Record<DetailField, string>;
  const answers = {} as Record<AnswerField, boolean>;
  for (const question of MEDICAL_QUESTIONS) {
    const answer = values[question.answer];
    if (answer === null) errors[question.answer] = 'Responda sí o no.';
    answers[question.answer] = answer === true;
    if (!('detail' in question)) continue;
    const detail = answer === true ? values[question.detail].trim() : '';
    if (answer === true && detail === '') errors[question.detail] = 'Complete este dato.';
    details[question.detail] = detail;
  }
  const signedBy = values.signedBy.trim();
  if (signedBy === '') errors.signedBy = 'Ingrese quién firmó la ficha.';

  if (Object.keys(errors).length > 0) return { errors };
  return {
    errors,
    input: { ...answers, ...details, bloodType: values.bloodType.trim(), healthRecommendations: values.healthRecommendations.trim(), signedBy },
  };
}
