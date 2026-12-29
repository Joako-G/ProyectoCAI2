import { isValidEmailFormat } from '../../shared/email.js';
import { ValidationError } from '../../shared/errors.js';
import { isRealDate } from '../expenses/expense.validation.js';
import { ageOn } from '../members/member.age-category.js';
import { MAX_EMAIL_LENGTH, MAX_NAME_LENGTH, normalizeDni, normalizePhone } from '../members/member.validation.js';
import {
  CAMP_TURNOS,
  type CampEnrollmentInput,
  type CampEnrollmentQuery,
  type CampTurno,
  type NewCampEnrollmentInput,
  type PickupPerson,
} from './camp-enrollment.types.js';
import type { CampRate } from './camp-season.types.js';

export const MAX_ADDRESS_LENGTH = 200;
/** A technical bound of the list, not a club rule. */
export const MAX_PICKUP_PERSONS = 20;

/** The club takes children from their 5th birthday on, with no maximum age (user's decision, 2026-12-29). */
export const MIN_CAMP_AGE = 5;

const DNI_MESSAGE = 'DNI must have 7 or 8 digits';
const PHONE_MESSAGE = 'Phone must have exactly 10 digits (area code + number, without 0, 15 or +54)';
const DATE_MESSAGE = 'Must be a date as YYYY-MM-DD';

const DAY_MS = 86_400_000;
const MAX_ID_LENGTH = 50;

const isWeekend = (time: number) => [0, 6].includes(new Date(time).getUTCDay());

/** The camp runs from Monday to Friday. Takes a date already checked. */
export function weekdayError(date: string): string | undefined {
  return isWeekend(Date.parse(date)) ? 'Must be a day from Monday to Friday' : undefined;
}

/** The days from Monday to Friday between two checked dates, both included: what a price per day charges. */
export function campDays(startsOn: string, endsOn: string): number {
  let days = 0;
  for (let time = Date.parse(startsOn); time <= Date.parse(endsOn); time += DAY_MS) if (!isWeekend(time)) days += 1;
  return days;
}

/**
 * The last day of a price with a fixed length, inclusive, and never after the season. The days are calendar days, weekends
 * included, and the start day is the first one; a whole month lasts until the end of the calendar month it starts in
 * (the club's answer, 2026-12-29). Takes a date already checked to be within the season.
 */
export function campEndDate(startsOn: string, rate: Pick<CampRate, 'unit' | 'days'>, seasonEnd: string): string {
  const date = new Date(`${startsOn}T00:00:00Z`);
  if (rate.unit === 'month') date.setUTCMonth(date.getUTCMonth() + 1, 0);
  else date.setUTCDate(date.getUTCDate() + (rate.days ?? 1) - 1);
  const endsOn = date.toISOString().slice(0, 10);
  return endsOn < seasonEnd ? endsOn : seasonEnd;
}

type Errors = Record<string, string>;

const asObject = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

function requiredText(value: unknown, field: string, max: number, errors: Errors): string {
  const result = text(value);
  if (result === '') errors[field] = 'Required';
  else if (result.length > max) errors[field] = `Must be at most ${max} characters`;
  return result;
}

/** A person's name: at least one letter and no digits. */
function requiredName(value: unknown, field: string, max: number, errors: Errors): string {
  const result = requiredText(value, field, max, errors);
  if (!errors[field] && (!/\p{L}/u.test(result) || /\d/.test(result))) errors[field] = 'Must have letters and no numbers';
  return result;
}

function pickupPersonsOf(value: unknown, errors: Errors): PickupPerson[] {
  if (!Array.isArray(value) || value.length > MAX_PICKUP_PERSONS) {
    errors.pickupPersons = `Must be a list of at most ${MAX_PICKUP_PERSONS} persons`;
    return [];
  }
  return value.map((entry, index) => {
    const person = asObject(entry);
    const field = (name: string) => `pickupPersons.${index}.${name}`;
    const fullName = requiredName(person.fullName, field('fullName'), MAX_NAME_LENGTH * 2, errors);
    const dni = normalizeDni(text(person.dni));
    if (!dni) errors[field('dni')] = DNI_MESSAGE;
    const relationship = requiredText(person.relationship, field('relationship'), MAX_NAME_LENGTH, errors);
    return { fullName, dni: dni ?? '', relationship };
  });
}

function enrollmentOf(body: unknown, today: string, errors: Errors): CampEnrollmentInput {
  const record = asObject(body);
  const firstName = requiredName(record.firstName, 'firstName', MAX_NAME_LENGTH, errors);
  const lastName = requiredName(record.lastName, 'lastName', MAX_NAME_LENGTH, errors);
  const dni = normalizeDni(text(record.dni));
  if (!dni) errors.dni = DNI_MESSAGE;

  const birthDate = text(record.birthDate);
  if (!isRealDate(birthDate)) errors.birthDate = DATE_MESSAGE;
  else if (birthDate > today) errors.birthDate = 'Cannot be in the future';

  const address = requiredText(record.address, 'address', MAX_ADDRESS_LENGTH, errors);

  const phones: Pick<CampEnrollmentInput, 'ownPhone' | 'fatherPhone' | 'motherPhone'> = {};
  for (const field of ['ownPhone', 'fatherPhone', 'motherPhone'] as const) {
    const value = text(record[field]);
    if (value === '') continue;
    const phone = normalizePhone(value);
    if (phone) phones[field] = phone;
    else errors[field] = PHONE_MESSAGE;
  }
  if (!text(record.fatherPhone) && !text(record.motherPhone)) errors.phones = 'The phone of the father or of the mother is required';

  const email = text(record.email);
  if (email && (email.length > MAX_EMAIL_LENGTH || !isValidEmailFormat(email))) errors.email = 'Email is not valid';

  const turno = record.turno as CampTurno;
  if (!CAMP_TURNOS.includes(turno)) errors.turno = `Must be one of ${CAMP_TURNOS.join(', ')}`;
  // Whether the season has this price is the service's to check.
  const modality = requiredText(record.modality, 'modality', MAX_ID_LENGTH, errors);

  const startsOn = text(record.startsOn);
  if (!isRealDate(startsOn)) errors.startsOn = DATE_MESSAGE;
  const endsOn = text(record.endsOn);
  if (endsOn !== '' && !isRealDate(endsOn)) errors.endsOn = DATE_MESSAGE;

  const pickupPersons = pickupPersonsOf(record.pickupPersons, errors);

  return { firstName, lastName, dni: dni ?? '', birthDate, address, ...phones, ...(email && { email }), turno, modality, startsOn, ...(endsOn && { endsOn }), pickupPersons };
}

function consentOf(body: unknown, today: string, errors: Errors): NewCampEnrollmentInput['consent'] {
  const consent = asObject(asObject(body).consent);
  const guardianName = requiredName(consent.guardianName, 'consent.guardianName', MAX_NAME_LENGTH * 2, errors);
  const givenOn = text(consent.givenOn);
  if (!isRealDate(givenOn)) errors['consent.givenOn'] = DATE_MESSAGE;
  else if (givenOn > today) errors['consent.givenOn'] = 'Cannot be in the future';
  return { guardianName, givenOn };
}

function checked<T>(build: (errors: Errors) => T): T {
  const errors: Errors = {};
  const result = build(errors);
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return result;
}

/** Validates the data of an enrollment, reporting every wrong field at once, and keeps only the known fields. */
export function parseEnrollment(body: unknown, today: string): CampEnrollmentInput {
  return checked((errors) => enrollmentOf(body, today, errors));
}

/** The error of a valid birth date under the minimum age on `today`, the day the child is enrolled. */
export function minimumAgeError(birthDate: string, today: string): string | undefined {
  return ageOn(birthDate, today) < MIN_CAMP_AGE ? `The child must be at least ${MIN_CAMP_AGE} years old` : undefined;
}

/** A new enrollment also needs the minimum age and the consent of the signed form. */
export function parseNewEnrollment(body: unknown, today: string): NewCampEnrollmentInput {
  return checked((errors) => {
    const input = enrollmentOf(body, today, errors);
    const tooYoung = errors.birthDate ? undefined : minimumAgeError(input.birthDate, today);
    if (tooYoung) errors.birthDate = tooYoung;
    return { ...input, consent: consentOf(body, today, errors) };
  });
}

/** A blank filter is no filter; an unusable one is an error, never ignored. */
export function parseEnrollmentQuery(query: unknown): CampEnrollmentQuery {
  const record = asObject(query);
  return checked((errors) => {
    const result: CampEnrollmentQuery = {};
    const turno = text(record.turno);
    if (turno !== '') {
      if (CAMP_TURNOS.includes(turno as CampTurno)) result.turno = turno as CampTurno;
      else errors.turno = `Must be one of ${CAMP_TURNOS.join(', ')}`;
    }
    const modality = text(record.modality);
    // Any id: an enrollment may keep a price that is no longer in the season.
    if (modality !== '') result.modality = modality;
    for (const field of ['date', 'from', 'to'] as const) {
      const value = text(record[field]);
      if (value === '') continue;
      if (isRealDate(value)) result[field] = value;
      else errors[field] = DATE_MESSAGE;
    }
    if (result.from && result.to && result.from > result.to) errors.to = 'Must not be before from';
    const dni = text(record.dni);
    if (dni !== '') {
      const digits = dni.replace(/[.\s]/g, '');
      if (/^\d{1,8}$/.test(digits)) result.dni = digits;
      else errors.dni = 'Must be digits of a DNI';
    }
    return result;
  });
}
