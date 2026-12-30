import type { BenefitConcept, Coverage, FeeCoverage, ScholarshipType, ScholarshipTypeInput } from '../types/scholarship';
import { CONCEPTS } from './scholarship-format';

export const MAX_NAME_LENGTH = 40;
export const MAX_NOTE_LENGTH = 300;
export const MAX_DURATION_MONTHS = 120;

/** `other` leaves the number of months to `months`; the rest are the usual ones. */
export type DurationChoice = '1' | '6' | '12' | 'none' | 'other';

export interface ScholarshipTypeForm {
  name: string;
  coverage: Record<BenefitConcept, { kind: Coverage['kind']; value: string }>;
  duration: DurationChoice;
  months: string;
  surcharge: boolean;
}

export type ScholarshipTypeErrors = Partial<Record<'name' | 'months' | 'coverage' | BenefitConcept, string>>;

/** Digits a value may have. Eight pesos digits stay under the backend's cap of 100 million. */
export const maxDigits = (kind: Coverage['kind']) => (kind === 'percent' ? 3 : 8);

const USUAL_MONTHS = [1, 6, 12];

export function formOf(type?: ScholarshipType): ScholarshipTypeForm {
  const coverage = Object.fromEntries(
    CONCEPTS.map(({ key }) => [key, type ? { kind: type.coverage[key].kind, value: String(type.coverage[key].value) } : { kind: 'percent', value: '0' }]),
  ) as ScholarshipTypeForm['coverage'];
  const months = type ? type.durationMonths : 12;
  const duration = months === null ? 'none' : USUAL_MONTHS.includes(months) ? (String(months) as DurationChoice) : 'other';
  return { name: type?.name ?? '', coverage, duration, months: duration === 'other' ? String(months) : '', surcharge: type?.surcharge ?? true };
}

/** Early feedback only; the backend decides. An empty value covers nothing. */
export function validateScholarshipType(form: ScholarshipTypeForm): { errors: ScholarshipTypeErrors; input?: ScholarshipTypeInput } {
  const errors: ScholarshipTypeErrors = {};
  const name = form.name.trim();
  if (!name) errors.name = 'Ingresá el nombre de la beca.';

  const coverage = {} as FeeCoverage;
  for (const { key } of CONCEPTS) {
    const { kind, value } = form.coverage[key];
    coverage[key] = { kind, value: Number(value) };
    if (kind === 'percent' && coverage[key].value > 100) errors[key] = 'El porcentaje va de 0 a 100.';
  }
  if (CONCEPTS.every(({ key }) => coverage[key].value === 0)) errors.coverage = 'La beca tiene que cubrir al menos un concepto.';

  const durationMonths = form.duration === 'none' ? null : Number(form.duration === 'other' ? form.months : form.duration);
  if (durationMonths !== null && (durationMonths < 1 || durationMonths > MAX_DURATION_MONTHS)) {
    errors.months = `Ingresá una cantidad de meses de 1 a ${MAX_DURATION_MONTHS}.`;
  }
  return Object.keys(errors).length > 0 ? { errors } : { errors, input: { name, coverage, durationMonths, surcharge: form.surcharge } };
}
