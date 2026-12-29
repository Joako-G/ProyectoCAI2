import { describe, expect, it } from 'vitest';
import { buildCampSeason, buildEnrollment, DAILY_RATE } from '../test/fixtures';
import { emptyEnrollmentForm, latestBirthDate, toEnrollmentFormValues, validateEnrollmentForm, type EnrollmentFormValues } from './enrollment-validation';

const context = { today: '2026-12-23', season: buildCampSeason(), isNew: true };

const filled: EnrollmentFormValues = {
  ...emptyEnrollmentForm('2026-12-23'),
  firstName: ' Mora ',
  lastName: 'Paz',
  dni: '50111222',
  birthDate: '2018-03-04',
  address: 'San Martín 100',
  motherPhone: '381 555-0000',
  turno: 'morning',
  modality: 'month',
  startsOn: '2027-01-04',
  guardianName: 'Laura Gil',
};

describe('validateEnrollmentForm', () => {
  it('builds the body of a new enrollment, trimmed and without blank optional fields', () => {
    expect(validateEnrollmentForm(filled, context)).toEqual({
      errors: {},
      input: {
        firstName: 'Mora', lastName: 'Paz', dni: '50111222', birthDate: '2018-03-04', address: 'San Martín 100',
        motherPhone: '3815550000', turno: 'morning', modality: 'month', startsOn: '2027-01-04', pickupPersons: [],
        consent: { guardianName: 'Laura Gil', givenOn: '2026-12-23' },
      },
    });
  });

  it('reports every missing field with the keys of the backend', () => {
    const { errors, input } = validateEnrollmentForm({ ...emptyEnrollmentForm('2026-12-23'), consentGivenOn: '' }, context);
    expect(input).toBeUndefined();
    expect(Object.keys(errors).sort()).toEqual([
      'address', 'birthDate', 'consent.givenOn', 'consent.guardianName', 'dni', 'firstName', 'lastName', 'modality', 'phones', 'startsOn', 'turno',
    ]);
  });

  it('refuses bad phones, email, future dates and a start outside the season', () => {
    const { errors } = validateEnrollmentForm(
      { ...filled, ownPhone: '123', email: 'x@', birthDate: '2027-01-01', consentGivenOn: '2027-01-01', startsOn: '2027-03-01' },
      context,
    );
    expect(Object.keys(errors).sort()).toEqual(['birthDate', 'consent.givenOn', 'email', 'ownPhone', 'startsOn']);
  });

  it('takes children from their 5th birthday on, counted today, with no maximum age', () => {
    const birthDateError = (birthDate: string) => validateEnrollmentForm({ ...filled, birthDate }, context).errors.birthDate;
    expect(birthDateError('2021-12-23')).toBeUndefined();
    expect(birthDateError('2005-01-01')).toBeUndefined();
    expect(birthDateError('2021-12-24')).toBe('Debe tener 5 años cumplidos.');
    expect(latestBirthDate('2026-12-23')).toBe('2021-12-23');
    expect(latestBirthDate('2028-02-29')).toBe('2023-02-28');
  });

  it('keeps a stored birth date under the minimum age on an edit', () => {
    const stored = buildEnrollment({ birthDate: '2022-06-01' });
    const editing = { ...context, isNew: false, stored };
    expect(validateEnrollmentForm(toEnrollmentFormValues(stored), editing).errors).toEqual({});
    expect(Object.keys(validateEnrollmentForm({ ...toEnrollmentFormValues(stored), birthDate: '2022-07-01' }, editing).errors)).toEqual(['birthDate']);
  });

  it('refuses names with numbers or without letters', () => {
    const { errors } = validateEnrollmentForm({ ...filled, firstName: 'Mora 2', lastName: '---', guardianName: "María D'Angelo-Núñez" }, context);
    expect(Object.keys(errors).sort()).toEqual(['firstName', 'lastName']);
  });

  it('checks each authorized person', () => {
    const { errors } = validateEnrollmentForm({ ...filled, pickupPersons: [{ fullName: '', dni: '1', relationship: '' }] }, context);
    expect(Object.keys(errors).sort()).toEqual(['pickupPersons.0.dni', 'pickupPersons.0.fullName', 'pickupPersons.0.relationship']);
  });

  it('asks no consent on an edit and keeps an unchanged start outside the season', () => {
    const stored = buildEnrollment({ startsOn: '2026-12-01' });
    const { errors, input } = validateEnrollmentForm(toEnrollmentFormValues(stored), { ...context, isNew: false, stored });
    expect(errors).toEqual({});
    expect(input).not.toHaveProperty('consent');
  });

  describe('with a price per day', () => {
    const daily = { ...context, season: buildCampSeason({ rates: [DAILY_RATE] }) };
    const errorOf = (endsOn: string) => validateEnrollmentForm({ ...filled, modality: 'daily', endsOn }, daily).errors.endsOn;

    it('sends the last day, which only this price asks for', () => {
      expect(validateEnrollmentForm({ ...filled, modality: 'daily', endsOn: '2027-01-06' }, daily).input).toMatchObject({ modality: 'daily', endsOn: '2027-01-06' });
      expect(validateEnrollmentForm({ ...filled, endsOn: '2027-01-06' }, context).input).not.toHaveProperty('endsOn');
    });

    it('needs a weekday from the start date to the end of the season', () => {
      expect(errorOf('')).toBe('Elija el último día.');
      expect(errorOf('2027-01-01')).toBe('El último día no puede ser anterior al primero.');
      expect(errorOf('2027-03-01')).toBe('La temporada termina el 28/02/2027.');
      expect(errorOf('2027-01-09')).toBe('La colonia es de lunes a viernes: elija un día de semana.');
      expect(errorOf('2027-01-04')).toBeUndefined();
    });
  });

  it('keeps a price that is no longer in the season while the period does not change', () => {
    const stored = buildEnrollment({ modality: 'old', modalityName: 'Vieja' });
    const editing = { ...context, isNew: false, stored };
    expect(validateEnrollmentForm(toEnrollmentFormValues(stored), editing).errors).toEqual({});
    expect(Object.keys(validateEnrollmentForm({ ...toEnrollmentFormValues(stored), startsOn: '2026-12-15' }, editing).errors)).toEqual(['modality']);
  });

  it('needs a start date from Monday to Friday, unless it was already stored', () => {
    const message = 'La colonia es de lunes a viernes: elija un día de semana.';
    for (const startsOn of ['2027-01-09', '2027-01-10']) {
      expect(validateEnrollmentForm({ ...filled, startsOn }, context).errors).toEqual({ startsOn: message });
      expect(validateEnrollmentForm({ ...filled, startsOn }, { ...context, stored: buildEnrollment({ startsOn }) }).errors).toEqual({});
    }
    expect(validateEnrollmentForm({ ...filled, startsOn: '2027-01-08' }, context).errors).toEqual({});
  });
});
