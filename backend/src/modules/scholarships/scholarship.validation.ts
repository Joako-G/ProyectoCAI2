import { ValidationError } from '../../shared/errors.js';
import { BENEFIT_CONCEPTS, type FeeCoverage } from '../payments/fee-benefit.js';
import { PERIOD_PATTERN } from '../payments/pricing.js';
import type { Period } from '../payments/pricing.types.js';
import type { ScholarshipGrantInput, ScholarshipTypeInput } from './scholarship.types.js';

export const MAX_SCHOLARSHIP_NAME_LENGTH = 40;
export const MAX_DURATION_MONTHS = 120;
export const MAX_NOTE_LENGTH = 300;
// Only stops a typo; no fee of the club comes near it.
const MAX_AMOUNT = 100_000_000;

const asRecord = (value: unknown) => (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const isWholeBetween = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

function parseCoverage(raw: unknown, errors: Record<string, string>): FeeCoverage {
  const given = asRecord(raw);
  const coverage = {} as FeeCoverage;
  for (const concept of BENEFIT_CONCEPTS) {
    const { kind, value } = asRecord(given[concept]);
    if (kind !== 'percent' && kind !== 'amount') errors[concept] = 'Must be a percentage or a fixed amount';
    else if (!isWholeBetween(value, 0, kind === 'percent' ? 100 : MAX_AMOUNT)) {
      errors[concept] = kind === 'percent' ? 'Must be a whole percentage from 0 to 100' : 'Must be a whole amount of zero or more';
    } else coverage[concept] = { kind, value };
  }
  return coverage;
}

export function validateScholarshipType(raw: unknown): ScholarshipTypeInput {
  const errors: Record<string, string> = {};
  const input = asRecord(raw);

  const name = text(input.name);
  if (!name) errors.name = 'Name is required';
  else if (name.length > MAX_SCHOLARSHIP_NAME_LENGTH) errors.name = `Name must be at most ${MAX_SCHOLARSHIP_NAME_LENGTH} characters`;

  const coverage = parseCoverage(input.coverage, errors);
  const covered = Object.values(coverage);
  if (covered.length === BENEFIT_CONCEPTS.length && covered.every(({ value }) => value === 0)) {
    errors.coverage = 'A scholarship must cover something';
  }

  // Null is an answer (no expiry), so a missing duration is an error and never read as one.
  const { durationMonths, surcharge } = input;
  if (durationMonths !== null && !isWholeBetween(durationMonths, 1, MAX_DURATION_MONTHS)) {
    errors.durationMonths = `Must be a whole number of months from 1 to ${MAX_DURATION_MONTHS}, or null for no expiry`;
  }
  if (typeof surcharge !== 'boolean') errors.surcharge = 'Must be true or false';

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return { name, coverage, durationMonths: durationMonths as number | null, surcharge: surcharge as boolean };
}

export function requirePeriod(value: unknown, field: string): Period {
  if (typeof value !== 'string' || !PERIOD_PATTERN.test(value)) throw new ValidationError({ [field]: 'Must be a valid month (YYYY-MM)' });
  return value;
}

export function validateScholarshipGrant(raw: unknown): ScholarshipGrantInput {
  const input = asRecord(raw);
  const typeId = text(input.typeId);
  if (!typeId) throw new ValidationError({ typeId: 'Required' });
  const from = requirePeriod(input.from, 'from');
  const through = input.through === undefined || input.through === null ? input.through : requirePeriod(input.through, 'through');
  if (through && through < from) throw new ValidationError({ through: 'The last month cannot be before the first' });
  const note = text(input.note);
  if (note.length > MAX_NOTE_LENGTH) throw new ValidationError({ note: `Must be at most ${MAX_NOTE_LENGTH} characters` });
  return { typeId, from, ...(through === undefined ? {} : { through }), ...(note ? { note } : {}) };
}
