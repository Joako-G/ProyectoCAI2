import { describe, expect, it } from 'vitest';
import { campDays, campEndDate, parseEnrollment, parseEnrollmentQuery, parseNewEnrollment } from '../../src/modules/camp/camp-enrollment.validation.js';
import { DEFAULT_CAMP_SEASON } from '../../src/modules/camp/camp-season.types.js';
import { parseMedicalRecord } from '../../src/modules/camp/camp-medical.validation.js';
import { ValidationError } from '../../src/shared/errors.js';
import { enrollmentBody, medicalBody, NOW } from './enrollment.helpers.js';

const TODAY = NOW.toISOString().slice(0, 10);

function fieldErrors(run: () => unknown): string[] {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return Object.keys((error as ValidationError).fieldErrors).sort();
  }
  throw new Error('Expected a validation error');
}

describe('camp end date', () => {
  // The end date is the last day of the period, and the start date is day one.
  it.each([
    ['week', '2027-01-04', '2027-01-10'],
    ['fortnight', '2027-01-04', '2027-01-18'],
    ['month', '2027-01-04', '2027-01-31'],
    ['month', '2027-01-29', '2027-01-31'],
    ['month', '2026-12-14', '2026-12-31'],
    ['fortnight', '2026-12-28', '2027-01-11'],
    ['month', '2027-02-15', '2027-02-28'],
    ['month', '2028-02-15', '2028-02-29'],
  ] as const)('gives a %s from %s the end date %s', (modality, startsOn, endsOn) => {
    const rate = DEFAULT_CAMP_SEASON.rates.find(({ id }) => id === modality)!;
    expect(campEndDate(startsOn, rate, '2030-12-31')).toBe(endsOn);
  });

  it.each([
    ['2027-01-04', '2027-01-04', 1],
    ['2027-01-04', '2027-01-08', 5],
    ['2027-01-07', '2027-01-12', 4],
    ['2027-01-04', '2027-01-18', 11],
  ])('counts the camp days from %s to %s without the weekends', (startsOn, endsOn, days) => {
    expect(campDays(startsOn, endsOn)).toBe(days);
  });
});

describe('camp enrollment validation', () => {
  it('normalizes the DNI, the phones and the pick-up persons, and drops unknown fields', () => {
    const input = parseEnrollment(
      enrollmentBody({
        dni: '50.111.222',
        ownPhone: '(3825) 55-0003',
        fatherPhone: '',
        email: ' familia@club.test ',
        pickupPersons: [{ fullName: ' Abuela Ficticia ', dni: '8.111.222', relationship: 'Abuela', extra: 1 }],
        memberId: 'forged',
      }),
      TODAY,
    );
    expect(input).toEqual({
      firstName: 'Mora',
      lastName: 'Sintética',
      dni: '50111222',
      birthDate: '2018-05-10',
      address: 'Calle Falsa 123',
      ownPhone: '3825550003',
      motherPhone: '3825550001',
      email: 'familia@club.test',
      turno: 'morning',
      modality: 'fortnight',
      startsOn: '2027-01-04',
      pickupPersons: [{ fullName: 'Abuela Ficticia', dni: '8111222', relationship: 'Abuela' }],
    });
  });

  it('reports every missing field at once', () => {
    expect(fieldErrors(() => parseEnrollment({}, TODAY))).toEqual(
      ['address', 'birthDate', 'dni', 'firstName', 'lastName', 'modality', 'phones', 'pickupPersons', 'startsOn', 'turno'],
    );
  });

  it.each([
    ['firstName', { firstName: 'Mora 2' }],
    ['lastName', { lastName: '---' }],
    ['dni', { dni: '123456' }],
    ['birthDate', { birthDate: '2018-02-30' }],
    ['birthDate', { birthDate: '2027-01-01' }],
    ['phones', { motherPhone: undefined, ownPhone: '3825550003' }],
    ['motherPhone', { motherPhone: '15550001' }],
    ['fatherPhone', { fatherPhone: '1' }],
    ['ownPhone', { ownPhone: 'abc' }],
    ['email', { email: 'not-an-email' }],
    ['turno', { turno: 'night' }],
    ['modality', { modality: ' ' }],
    ['endsOn', { endsOn: '18/01/2027' }],
    ['startsOn', { startsOn: '04/01/2027' }],
    ['pickupPersons', { pickupPersons: 'none' }],
  ])('refuses a wrong %s', (field, override) => {
    expect(fieldErrors(() => parseEnrollment(enrollmentBody(override), TODAY))).toEqual([field]);
  });

  it('requires the name, DNI and relationship of each pick-up person', () => {
    const body = enrollmentBody({ pickupPersons: [{ fullName: '', dni: '12', relationship: ' ' }] });
    expect(fieldErrors(() => parseEnrollment(body, TODAY))).toEqual(['pickupPersons.0.dni', 'pickupPersons.0.fullName', 'pickupPersons.0.relationship']);
  });

  it('requires the guardian consent of the signed form, not dated in the future, on a new enrollment', () => {
    expect(parseNewEnrollment(enrollmentBody(), TODAY).consent).toEqual({ guardianName: 'Tutora Inventada', givenOn: '2026-12-20' });
    expect(fieldErrors(() => parseNewEnrollment(enrollmentBody({ consent: undefined }), TODAY))).toEqual(['consent.givenOn', 'consent.guardianName']);
    expect(fieldErrors(() => parseNewEnrollment(enrollmentBody({ consent: { guardianName: 'A', givenOn: '2026-12-24' } }), TODAY))).toEqual(['consent.givenOn']);
    // Both sets of errors come together.
    expect(fieldErrors(() => parseNewEnrollment(enrollmentBody({ dni: '', consent: undefined }), TODAY))).toEqual(['consent.givenOn', 'consent.guardianName', 'dni']);
  });

  // TODAY is 2026-12-23: the age counts on the day of the enrollment, not on the day the camp starts.
  it('takes children from their 5th birthday on, with no maximum age', () => {
    expect(parseNewEnrollment(enrollmentBody({ birthDate: '2021-12-23' }), TODAY).birthDate).toBe('2021-12-23');
    expect(parseNewEnrollment(enrollmentBody({ birthDate: '2005-01-01' }), TODAY).birthDate).toBe('2005-01-01');
    expect(fieldErrors(() => parseNewEnrollment(enrollmentBody({ birthDate: '2021-12-24', dni: '' }), TODAY))).toEqual(['birthDate', 'dni']);
  });

  it('normalizes the list filters and refuses unusable ones', () => {
    expect(parseEnrollmentQuery({ turno: 'afternoon', modality: 'month', date: '2027-01-05', from: '2027-01-01', to: '2027-01-31', dni: '50.111', other: 'x' }))
      .toEqual({ turno: 'afternoon', modality: 'month', date: '2027-01-05', from: '2027-01-01', to: '2027-01-31', dni: '50111' });
    expect(parseEnrollmentQuery({ turno: '', dni: ' ' })).toEqual({});
    expect(fieldErrors(() => parseEnrollmentQuery({ turno: 'x', date: 'z', from: '2027-02-01', to: '2027-01-01', dni: 'abc' })))
      .toEqual(['date', 'dni', 'to', 'turno']);
  });
});

describe('camp medical record validation', () => {
  it('keeps the answers and only the details of the answers that are yes', () => {
    const record = parseMedicalRecord(medicalBody({ heartConditionDetail: 'ignored because the answer is no' }));
    expect(record).toEqual({
      bloodType: '0 RH+',
      allergic: true,
      allergyDetail: 'Penicilina',
      asthmatic: false,
      epileptic: false,
      heartCondition: false,
      heartConditionDetail: '',
      jointBoneCondition: false,
      jointBoneConditionDetail: '',
      eatingDisorder: false,
      eatingDisorderDetail: '',
      healthRecommendations: 'Usar protector solar',
      takesMedication: false,
      medicationDetail: '',
      signedBy: 'Tutora Inventada',
    });
  });

  it('requires every yes or no answer and the signature', () => {
    expect(fieldErrors(() => parseMedicalRecord({}))).toEqual(
      ['allergic', 'asthmatic', 'eatingDisorder', 'epileptic', 'heartCondition', 'jointBoneCondition', 'signedBy', 'takesMedication'],
    );
  });

  it('asks which one when an answer with a detail is yes', () => {
    const body = medicalBody({ allergyDetail: ' ', heartCondition: true, jointBoneCondition: true, eatingDisorder: true, takesMedication: true });
    expect(fieldErrors(() => parseMedicalRecord(body))).toEqual(['allergyDetail', 'eatingDisorderDetail', 'heartConditionDetail', 'jointBoneConditionDetail', 'medicationDetail']);
  });

  it('bounds the texts and never repeats a value in an error', () => {
    const long = 'x'.repeat(2000);
    const body = medicalBody({ bloodType: long, allergyDetail: long, healthRecommendations: long });
    expect(fieldErrors(() => parseMedicalRecord(body))).toEqual(['allergyDetail', 'bloodType', 'healthRecommendations']);
    try {
      parseMedicalRecord(body);
    } catch (error) {
      expect(JSON.stringify((error as ValidationError).fieldErrors)).not.toContain('xxx');
    }
  });
});
