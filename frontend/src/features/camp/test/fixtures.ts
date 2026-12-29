import type { CampSeason } from '../types/camp';
import type { CampCharge } from '../types/charge';
import type { CampEnrollment } from '../types/enrollment';
import type { CampMedicalRecord } from '../types/medical';

export function buildCampSeason(overrides: Partial<CampSeason> = {}): CampSeason {
  return {
    startDate: '2026-12-14',
    endDate: '2027-02-28',
    weekPrice: 70000,
    fortnightPrice: 120000,
    monthPrice: 220000,
    memberDiscountAmount: 20000,
    agreementDiscountPercent: 20,
    cashDiscountAmount: 5000,
    ...overrides,
  };
}

export function buildEnrollment(overrides: Partial<CampEnrollment> = {}): CampEnrollment {
  return {
    id: 'enr-1',
    firstName: 'Mora',
    lastName: 'Paz',
    dni: '50111222',
    birthDate: '2018-03-04',
    address: 'San Martín 100',
    motherPhone: '3815550000',
    turno: 'morning',
    modality: 'fortnight',
    startsOn: '2026-12-14',
    endsOn: '2026-12-28',
    pickupPersons: [{ fullName: 'Rosa Gil', dni: '20111222', relationship: 'Abuela' }],
    consent: { guardianName: 'Laura Gil', givenOn: '2026-12-01', recordedBy: 'user-1', recordedAt: '2026-12-01T13:00:00.000Z' },
    createdBy: 'user-1',
    createdAt: '2026-12-01T13:00:00.000Z',
    ...overrides,
  };
}

export function buildCharge(overrides: Partial<CampCharge> = {}): CampCharge {
  return {
    id: 'charge-1',
    receiptNumber: 41,
    requestId: 'request-0000-1',
    enrollmentId: 'enr-1',
    childName: 'Mora Paz',
    dni: '50111222',
    modality: 'fortnight',
    turno: 'morning',
    startsOn: '2026-12-14',
    endsOn: '2026-12-28',
    listPrice: 120000,
    discount: 'none',
    discountAmount: 0,
    amount: 120000,
    method: 'cash',
    date: '2026-12-10',
    createdBy: 'user-1',
    createdAt: '2026-12-10T13:00:00.000Z',
    ...overrides,
  };
}

export function buildMedicalRecord(overrides: Partial<CampMedicalRecord> = {}): CampMedicalRecord {
  return {
    enrollmentId: 'enr-1',
    bloodType: 'A+',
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
    healthRecommendations: '',
    takesMedication: false,
    medicationDetail: '',
    signedBy: 'Laura Gil',
    updatedBy: 'user-1',
    updatedAt: '2026-12-01T13:00:00.000Z',
    ...overrides,
  };
}
