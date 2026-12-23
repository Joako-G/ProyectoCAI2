import { isValidEmail, normalizePhone } from '../../../utils/contact-format';
import { MAX_EMAIL_LENGTH, MAX_NAME_LENGTH } from '../../members/utils/member-validation';
import type { CampSeason } from '../types/camp';
import type { CampEnrollment, CampEnrollmentInput, CampModality, CampTurno, NewCampEnrollmentInput, PickupPerson } from '../types/enrollment';

// Mirrors backend/src/modules/camp/camp-enrollment.validation.ts, with the same field keys. Messages are UI copy.

export const MAX_ADDRESS_LENGTH = 200;
export const MAX_PICKUP_PERSONS = 20;

type TextField = 'firstName' | 'lastName' | 'dni' | 'birthDate' | 'address' | 'ownPhone' | 'fatherPhone' | 'motherPhone' | 'email' | 'startsOn';

/** Form state: every input is text. */
export type EnrollmentFormValues = Record<TextField, string> & {
  turno: CampTurno | '';
  modality: CampModality | '';
  pickupPersons: PickupPerson[];
  guardianName: string;
  consentGivenOn: string;
};

/** By the field names of the backend, for example `pickupPersons.0.dni`. */
export type EnrollmentFormErrors = Record<string, string>;

const DNI_MESSAGE = 'Ingrese un DNI de 7 u 8 dígitos.';
const PHONE_MESSAGE = 'Ingrese 10 dígitos: código de área y número, sin 0 ni 15.';
const PARENT_PHONE_MESSAGE = 'Ingrese el teléfono del papá o de la mamá.';
const FUTURE_MESSAGE = 'La fecha no puede ser futura.';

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
  startsOn: 'La fecha de inicio debe estar dentro de la temporada.',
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

export function emptyEnrollmentForm(today: string): EnrollmentFormValues {
  return {
    firstName: '', lastName: '', dni: '', birthDate: '', address: '', ownPhone: '', fatherPhone: '', motherPhone: '', email: '',
    turno: '', modality: '', startsOn: '', pickupPersons: [], guardianName: '', consentGivenOn: today,
  };
}

export function toEnrollmentFormValues(enrollment: CampEnrollment): EnrollmentFormValues {
  const { firstName, lastName, dni, birthDate, address, ownPhone = '', fatherPhone = '', motherPhone = '', email = '' } = enrollment;
  return {
    firstName, lastName, dni, birthDate, address, ownPhone, fatherPhone, motherPhone, email,
    turno: enrollment.turno,
    modality: enrollment.modality,
    startsOn: enrollment.startsOn,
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
  /** The start date already stored: unchanged, it is not checked against the season again. */
  storedStartsOn?: string;
}

export function validateEnrollmentForm(
  values: EnrollmentFormValues,
  context: ValidationContext,
): { errors: EnrollmentFormErrors; input?: CampEnrollmentInput | NewCampEnrollmentInput } {
  const { today, season, isNew, storedStartsOn } = context;
  const errors: EnrollmentFormErrors = {};

  function required(key: string, value: string, max: number, message: string): string {
    const text = value.trim();
    if (text === '') errors[key] = message;
    else if (text.length > max) errors[key] = `Admite hasta ${max} caracteres.`;
    return text;
  }

  const firstName = required('firstName', values.firstName, MAX_NAME_LENGTH, FIELD_MESSAGE.firstName!);
  const lastName = required('lastName', values.lastName, MAX_NAME_LENGTH, FIELD_MESSAGE.lastName!);
  const address = required('address', values.address, MAX_ADDRESS_LENGTH, FIELD_MESSAGE.address!);
  if (!/^\d{7,8}$/.test(values.dni)) errors.dni = DNI_MESSAGE;
  if (!values.birthDate) errors.birthDate = FIELD_MESSAGE.birthDate!;
  else if (values.birthDate > today) errors.birthDate = FUTURE_MESSAGE;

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
  if (!values.modality) errors.modality = FIELD_MESSAGE.modality!;
  if (!values.startsOn) errors.startsOn = 'Elija la fecha de inicio.';
  else if (season && values.startsOn !== storedStartsOn && (values.startsOn < season.startDate || values.startsOn > season.endDate)) {
    errors.startsOn = FIELD_MESSAGE.startsOn!;
  }

  const pickupPersons = values.pickupPersons.map((person, index) => {
    const key = (name: string) => `pickupPersons.${index}.${name}`;
    const fullName = required(key('fullName'), person.fullName, MAX_NAME_LENGTH * 2, PICKUP_MESSAGE.fullName!);
    const relationship = required(key('relationship'), person.relationship, MAX_NAME_LENGTH, PICKUP_MESSAGE.relationship!);
    if (!/^\d{7,8}$/.test(person.dni)) errors[key('dni')] = DNI_MESSAGE;
    return { fullName, dni: person.dni, relationship };
  });

  let consent: NewCampEnrollmentInput['consent'] | undefined;
  if (isNew) {
    const guardianName = required('consent.guardianName', values.guardianName, MAX_NAME_LENGTH * 2, FIELD_MESSAGE['consent.guardianName']!);
    if (!values.consentGivenOn) errors['consent.givenOn'] = FIELD_MESSAGE['consent.givenOn']!;
    else if (values.consentGivenOn > today) errors['consent.givenOn'] = FUTURE_MESSAGE;
    consent = { guardianName, givenOn: values.consentGivenOn };
  }

  if (Object.keys(errors).length > 0) return { errors };
  return {
    errors,
    input: {
      firstName, lastName, dni: values.dni, birthDate: values.birthDate, address, ...phones, ...(email && { email }),
      turno: values.turno as CampTurno, modality: values.modality as CampModality, startsOn: values.startsOn, pickupPersons,
      ...(consent && { consent }),
    },
  };
}
