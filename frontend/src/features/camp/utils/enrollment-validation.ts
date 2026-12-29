import { isValidEmail, normalizePhone } from '../../../utils/contact-format';
import { MAX_EMAIL_LENGTH, MAX_NAME_LENGTH, ageFromBirthDate } from '../../members/utils/member-validation';
import { formatIsoDate } from '../../members/utils/member-format';
import type { CampSeason } from '../types/camp';
import type { CampEnrollment, CampEnrollmentInput, CampTurno, NewCampEnrollmentInput, PickupPerson } from '../types/enrollment';
import { isWeekend } from './camp-rules';

// Mirrors backend/src/modules/camp/camp-enrollment.validation.ts, with the same field keys. Messages are UI copy.

export const MAX_ADDRESS_LENGTH = 200;
export const MAX_PICKUP_PERSONS = 20;
/** Completed years on the day of the enrollment; there is no maximum. */
export const MIN_CAMP_AGE = 5;

type TextField = 'firstName' | 'lastName' | 'dni' | 'birthDate' | 'address' | 'ownPhone' | 'fatherPhone' | 'motherPhone' | 'email' | 'startsOn' | 'endsOn';

/** Form state: every input is text. */
export type EnrollmentFormValues = Record<TextField, string> & {
  turno: CampTurno | '';
  modality: string;
  pickupPersons: PickupPerson[];
  guardianName: string;
  consentGivenOn: string;
};

/** By the field names of the backend, for example `pickupPersons.0.dni`. */
export type EnrollmentFormErrors = Record<string, string>;

const DNI_MESSAGE = 'Ingrese un DNI de 7 u 8 dígitos.';
const PHONE_MESSAGE = 'Ingrese 10 dígitos: código de área y número, sin 0 ni 15.';
const PARENT_PHONE_MESSAGE = 'Ingrese el teléfono del papá o de la mamá.';
const UNDER_MIN_AGE_MESSAGE = `Debe tener ${MIN_CAMP_AGE} años cumplidos.`;
const NAME_MESSAGE = 'Use solo letras, sin números.';
const FUTURE_MESSAGE = 'La fecha no puede ser futura.';

const OUT_OF_SEASON_MESSAGE = 'La fecha de inicio debe estar dentro de la temporada.';
export const WEEKEND_MESSAGE = 'La colonia es de lunes a viernes: elija un día de semana.';

const FIELD_MESSAGE: Record<string, string> = {
  firstName: 'Ingrese el nombre.',
  lastName: 'Ingrese el apellido.',
  dni: DNI_MESSAGE,
  birthDate: 'Ingrese una fecha de nacimiento válida.',
  address: 'Ingrese el domicilio.',
  ownPhone: PHONE_MESSAGE,
  fatherPhone: PHONE_MESSAGE,
  motherPhone: PHONE_MESSAGE,
  phones: PARENT_PHONE_MESSAGE,
  email: 'Ingrese un email válido.',
  turno: 'Elija el turno.',
  modality: 'Elija la modalidad.',
  startsOn: 'La fecha de inicio debe ser de lunes a viernes y estar dentro de la temporada.',
  endsOn: 'El último día debe ser de lunes a viernes y estar dentro de la temporada.',
  pickupPersons: `Se admiten hasta ${MAX_PICKUP_PERSONS} personas autorizadas.`,
  'consent.guardianName': 'Ingrese el nombre de quien firmó.',
  'consent.givenOn': 'Ingrese una fecha de firma válida.',
};

const PICKUP_MESSAGE: Record<string, string> = {
  fullName: 'Ingrese el nombre y apellido.',
  dni: DNI_MESSAGE,
  relationship: 'Ingrese el parentesco.',
};

/** Spanish copy for the field errors of a 400; an unknown field is left to the general message. */
export function translateEnrollmentFieldErrors(fieldErrors: Record<string, string>): EnrollmentFormErrors {
  return Object.fromEntries(
    Object.keys(fieldErrors).flatMap((field) => {
      const pickup = /^pickupPersons\.\d+\.(\w+)$/.exec(field);
      const message = pickup ? PICKUP_MESSAGE[pickup[1]!] : FIELD_MESSAGE[field];
      return message ? [[field, message]] : [];
    }),
  );
}

/** The birth date of a child who reaches the minimum age today. */
export function latestBirthDate(today: string): string {
  const date = `${Number(today.slice(0, 4)) - MIN_CAMP_AGE}${today.slice(4)}`;
  // The minimum age is odd, so a 29 February never lands on another leap year.
  return date.replace('-02-29', '-02-28');
}

export function emptyEnrollmentForm(today: string): EnrollmentFormValues {
  return {
    firstName: '', lastName: '', dni: '', birthDate: '', address: '', ownPhone: '', fatherPhone: '', motherPhone: '', email: '',
    turno: '', modality: '', startsOn: '', endsOn: '', pickupPersons: [], guardianName: '', consentGivenOn: today,
  };
}

export function toEnrollmentFormValues(enrollment: CampEnrollment): EnrollmentFormValues {
  const { firstName, lastName, dni, birthDate, address, ownPhone = '', fatherPhone = '', motherPhone = '', email = '' } = enrollment;
  return {
    firstName, lastName, dni, birthDate, address, ownPhone, fatherPhone, motherPhone, email,
    turno: enrollment.turno,
    modality: enrollment.modality,
    startsOn: enrollment.startsOn,
    endsOn: enrollment.endsOn,
    pickupPersons: enrollment.pickupPersons.map((person) => ({ ...person })),
    guardianName: enrollment.consent.guardianName,
    consentGivenOn: enrollment.consent.givenOn,
  };
}

interface ValidationContext {
  today: string;
  /** Unknown while it loads or when it cannot be read; the server checks the start date anyway. */
  season?: CampSeason;
  isNew: boolean;
  /** The enrollment being edited: what did not change is not checked against today's rules again. */
  stored?: CampEnrollment;
}

/** Whether an edit leaves the stay as it was saved, so its price and dates are kept even if the season changed. */
export function keepsPeriod(values: EnrollmentFormValues, stored: CampEnrollment | undefined, season?: CampSeason): boolean {
  if (!stored || values.modality !== stored.modality || values.startsOn !== stored.startsOn) return false;
  const daily = season?.rates.find(({ id }) => id === values.modality)?.unit === 'daily';
  return !daily || values.endsOn === stored.endsOn;
}

export function validateEnrollmentForm(
  values: EnrollmentFormValues,
  context: ValidationContext,
): { errors: EnrollmentFormErrors; input?: CampEnrollmentInput | NewCampEnrollmentInput } {
  const { today, season, isNew, stored } = context;
  const errors: EnrollmentFormErrors = {};

  function required(key: string, value: string, max: number, message: string): string {
    const text = value.trim();
    if (text === '') errors[key] = message;
    else if (text.length > max) errors[key] = `Admite hasta ${max} caracteres.`;
    return text;
  }

  function requiredName(key: string, value: string, max: number, message: string): string {
    const text = required(key, value, max, message);
    if (!errors[key] && (!/\p{L}/u.test(text) || /\d/.test(text))) errors[key] = NAME_MESSAGE;
    return text;
  }

  const firstName = requiredName('firstName', values.firstName, MAX_NAME_LENGTH, FIELD_MESSAGE.firstName!);
  const lastName = requiredName('lastName', values.lastName, MAX_NAME_LENGTH, FIELD_MESSAGE.lastName!);
  const address = required('address', values.address, MAX_ADDRESS_LENGTH, FIELD_MESSAGE.address!);
  if (!/^\d{7,8}$/.test(values.dni)) errors.dni = DNI_MESSAGE;
  if (!values.birthDate) errors.birthDate = FIELD_MESSAGE.birthDate!;
  else if (values.birthDate > today) errors.birthDate = FUTURE_MESSAGE;
  else if (values.birthDate !== stored?.birthDate && (ageFromBirthDate(values.birthDate, today) ?? 0) < MIN_CAMP_AGE) errors.birthDate = UNDER_MIN_AGE_MESSAGE;

  const phones: Pick<CampEnrollmentInput, 'ownPhone' | 'fatherPhone' | 'motherPhone'> = {};
  for (const field of ['ownPhone', 'fatherPhone', 'motherPhone'] as const) {
    if (values[field].trim() === '') continue;
    const phone = normalizePhone(values[field]);
    if (phone) phones[field] = phone;
    else errors[field] = PHONE_MESSAGE;
  }
  if (!values.fatherPhone.trim() && !values.motherPhone.trim()) errors.phones = PARENT_PHONE_MESSAGE;

  const email = values.email.trim();
  if (email && (email.length > MAX_EMAIL_LENGTH || !isValidEmail(email))) errors.email = FIELD_MESSAGE.email!;

  if (!values.turno) errors.turno = FIELD_MESSAGE.turno!;
  const kept = keepsPeriod(values, stored, season);
  const rate = season?.rates.find(({ id }) => id === values.modality);
  if (!values.modality || (season && !rate && !kept)) errors.modality = FIELD_MESSAGE.modality!;
  if (!values.startsOn) errors.startsOn = 'Elija la fecha de inicio.';
  else if (season && values.startsOn !== stored?.startsOn && (values.startsOn < season.startDate || values.startsOn > season.endDate)) {
    errors.startsOn = OUT_OF_SEASON_MESSAGE;
  } else if (values.startsOn !== stored?.startsOn && isWeekend(values.startsOn)) errors.startsOn = WEEKEND_MESSAGE;

  const daily = rate?.unit === 'daily';
  if (daily && !kept) {
    if (!values.endsOn) errors.endsOn = 'Elija el último día.';
    else if (values.startsOn && values.endsOn < values.startsOn) errors.endsOn = 'El último día no puede ser anterior al primero.';
    else if (season && values.endsOn > season.endDate) errors.endsOn = `La temporada termina el ${formatIsoDate(season.endDate)}.`;
    else if (isWeekend(values.endsOn)) errors.endsOn = WEEKEND_MESSAGE;
  }

  const pickupPersons = values.pickupPersons.map((person, index) => {
    const key = (name: string) => `pickupPersons.${index}.${name}`;
    const fullName = requiredName(key('fullName'), person.fullName, MAX_NAME_LENGTH * 2, PICKUP_MESSAGE.fullName!);
    const relationship = required(key('relationship'), person.relationship, MAX_NAME_LENGTH, PICKUP_MESSAGE.relationship!);
    if (!/^\d{7,8}$/.test(person.dni)) errors[key('dni')] = DNI_MESSAGE;
    return { fullName, dni: person.dni, relationship };
  });

  let consent: NewCampEnrollmentInput['consent'] | undefined;
  if (isNew) {
    const guardianName = requiredName('consent.guardianName', values.guardianName, MAX_NAME_LENGTH * 2, FIELD_MESSAGE['consent.guardianName']!);
    if (!values.consentGivenOn) errors['consent.givenOn'] = FIELD_MESSAGE['consent.givenOn']!;
    else if (values.consentGivenOn > today) errors['consent.givenOn'] = FUTURE_MESSAGE;
    consent = { guardianName, givenOn: values.consentGivenOn };
  }

  if (Object.keys(errors).length > 0) return { errors };
  return {
    errors,
    input: {
      firstName, lastName, dni: values.dni, birthDate: values.birthDate, address, ...phones, ...(email && { email }),
      turno: values.turno as CampTurno, modality: values.modality, startsOn: values.startsOn, ...(daily && { endsOn: values.endsOn }), pickupPersons,
      ...(consent && { consent }),
    },
  };
}
