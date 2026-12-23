import { describe, expect, it } from 'vitest';
import { buildCampSeason, buildEnrollment } from '../test/fixtures';
import { emptyEnrollmentForm, toEnrollmentFormValues, validateEnrollmentForm, type EnrollmentFormValues } from './enrollment-validation';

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

  it('checks each authorized person', () => {
    const { errors } = validateEnrollmentForm({ ...filled, pickupPersons: [{ fullName: '', dni: '1', relationship: '' }] }, context);
    expect(Object.keys(errors).sort()).toEqual(['pickupPersons.0.dni', 'pickupPersons.0.fullName', 'pickupPersons.0.relationship']);
  });

  it('asks no consent on an edit and keeps an unchanged start outside the season', () => {
    const stored = buildEnrollment({ startsOn: '2026-12-01' });
    const { errors, input } = validateEnrollmentForm(toEnrollmentFormValues(stored), { ...context, isNew: false, storedStartsOn: '2026-12-01' });
    expect(errors).toEqual({});
    expect(input).not.toHaveProperty('consent');
  });
});
