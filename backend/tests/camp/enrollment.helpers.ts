import type { AuditRecorder } from '../../src/modules/audit/audit.service.js';
import type { AuditRecordInput } from '../../src/modules/audit/audit.types.js';
import { createCampEnrollmentService } from '../../src/modules/camp/camp-enrollment.service.js';
import { createCampMedicalService } from '../../src/modules/camp/camp-medical.service.js';
import { createCampChargeService } from '../../src/modules/camp/camp-charge.service.js';
import { createPgCampChargeRepository } from '../../src/modules/camp/pg-camp-charge.repository.js';
import { DEFAULT_CAMP_SEASON, type CampSeason } from '../../src/modules/camp/camp-season.types.js';
import { createPgCampEnrollmentRepository } from '../../src/modules/camp/pg-camp-enrollment.repository.js';
import { createPgCampMedicalRepository } from '../../src/modules/camp/pg-camp-medical.repository.js';
import { resetTables, sharedPool } from '../helpers/postgres.js';

export const NOW = new Date('2026-12-23T15:00:00Z');

/** A complete synthetic enrollment body, as the secretary's screen will send it. */
export function enrollmentBody(overrides: Record<string, unknown> = {}) {
  return {
    firstName: 'Mora',
    lastName: 'Sintética',
    dni: '50111222',
    birthDate: '2018-05-10',
    address: 'Calle Falsa 123',
    motherPhone: '3825550001',
    turno: 'morning',
    modality: 'fortnight',
    startsOn: '2027-01-04',
    pickupPersons: [],
    consent: { guardianName: 'Tutora Inventada', givenOn: '2026-12-20' },
    ...overrides,
  };
}

export function medicalBody(overrides: Record<string, unknown> = {}) {
  return {
    bloodType: '0 RH+',
    allergic: true,
    allergyDetail: 'Penicilina',
    asthmatic: false,
    epileptic: false,
    heartCondition: false,
    jointBoneCondition: false,
    eatingDisorder: false,
    healthRecommendations: 'Usar protector solar',
    takesMedication: false,
    signedBy: 'Tutora Inventada',
    ...overrides,
  };
}

/** The real services over empty camp tables in this test file's PostgreSQL schema, with a fixed clock and fixed members. */
export async function createEnrollmentContext(members: Array<{ id: string; dni: string }> = []) {
  const pool = await sharedPool();
  await resetTables(pool, 'camp_medical_records', 'camp_enrollments');
  const recorded: AuditRecordInput[] = [];
  const audit: AuditRecorder = { record: async (input) => { recorded.push(input); } };
  const repository = createPgCampEnrollmentRepository(pool);
  // Tests may move the clock and the season under the medical record service.
  const clock = { now: NOW };
  const season: CampSeason = structuredClone(DEFAULT_CAMP_SEASON);
  const seasons = { get: async () => structuredClone(season) };
  const service = createCampEnrollmentService({
    repository,
    seasons,
    members: { list: async () => members },
    audit,
    now: () => NOW,
  });
  const medical = createCampMedicalService({ repository: createPgCampMedicalRepository(pool), enrollments: repository, seasons, audit, now: () => clock.now });
  return { pool, service, medical, recorded, clock, season };
}

export function setPrice(season: CampSeason, id: string, price: number) {
  season.rates.find((rate) => rate.id === id)!.price = price;
}

export function setDiscount(season: CampSeason, id: string, value: number) {
  season.discounts.find((discount) => discount.id === id)!.value = value;
}

export const DAILY_RATE = { id: 'day', name: 'Día suelto', price: 15_000, unit: 'daily' } as const;

export interface ChargeMember {
  id: string;
  dni: string;
  status: 'active' | 'inactive';
}

/** The enrollment context plus the charge service over the same tables, with a season and members the test may change. */
export async function createChargeContext(members: ChargeMember[] = []) {
  const context = await createEnrollmentContext(members);
  const { pool, recorded, season } = context;
  await pool.query('UPDATE receipt_counter SET last_number = 0');
  const repository = createPgCampChargeRepository(pool);
  const charges = createCampChargeService({
    repository,
    enrollments: createPgCampEnrollmentRepository(pool),
    seasons: { get: async () => structuredClone(season) },
    members: { list: async () => members },
    audit: { record: async (input) => { recorded.push(input); } },
    now: () => NOW,
  });
  return { ...context, charges, chargeRepository: repository, members };
}

export function chargeBody(enrollmentId: string, overrides: Record<string, unknown> = {}) {
  return { enrollmentId, discount: 'none', method: 'transfer', requestId: 'camp-request-1', ...overrides };
}
