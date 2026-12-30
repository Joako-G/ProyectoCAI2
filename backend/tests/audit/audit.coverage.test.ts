import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import type { AuditRepository } from '../../src/modules/audit/audit.repository.js';
import { createAuditService } from '../../src/modules/audit/audit.service.js';
import type { AuditEntry } from '../../src/modules/audit/audit.types.js';
import { createBackupService } from '../../src/modules/backup/backup.service.js';
import { createPgAuditRepository } from '../../src/modules/audit/pg-audit.repository.js';
import { DEFAULT_CAMP_SEASON } from '../../src/modules/camp/camp-season.types.js';
import { createCampSeasonService } from '../../src/modules/camp/camp-season.service.js';
import { createCampEnrollmentService } from '../../src/modules/camp/camp-enrollment.service.js';
import { createCampMedicalService } from '../../src/modules/camp/camp-medical.service.js';
import { createCampChargeService } from '../../src/modules/camp/camp-charge.service.js';
import { createPgCampChargeRepository } from '../../src/modules/camp/pg-camp-charge.repository.js';
import { createPgCampEnrollmentRepository } from '../../src/modules/camp/pg-camp-enrollment.repository.js';
import { createPgCampMedicalRepository } from '../../src/modules/camp/pg-camp-medical.repository.js';
import { createPgCampSeasonRepository } from '../../src/modules/camp/pg-camp-season.repository.js';
import { createCashCountService } from '../../src/modules/cashcount/cashcount.service.js';
import { createExpenseService } from '../../src/modules/expenses/expense.service.js';
import { createPgExpenseRepository } from '../../src/modules/expenses/pg-expense.repository.js';
import { createFaceEnrollmentService } from '../../src/modules/faces/face-enrollment.service.js';
import { createFaceService } from '../../src/modules/faces/face.service.js';
import { createPgCashCountRepository } from '../../src/modules/cashcount/pg-cashcount.repository.js';
import { createPgDisciplineRepository } from '../../src/modules/disciplines/pg-discipline.repository.js';
import { createDisciplineService } from '../../src/modules/disciplines/discipline.service.js';
import { createPgAgeCategoryRepository } from '../../src/modules/members/pg-age-category.repository.js';
import { createAgeCategoryService } from '../../src/modules/members/age-category.service.js';
import { createPgMemberRepository } from '../../src/modules/members/pg-member.repository.js';
import { CURRENT_CONSENT_TEXT_VERSION } from '../../src/modules/members/member.consent.js';
import { createMemberService } from '../../src/modules/members/member.service.js';
import { createPgMembershipRepository } from '../../src/modules/memberships/pg-membership.repository.js';
import { createMembershipService } from '../../src/modules/memberships/membership.service.js';
import { createPgActivityPauseRepository } from '../../src/modules/payments/pg-activity-pause.repository.js';
import { createPgPaymentRepository } from '../../src/modules/payments/pg-payment.repository.js';
import { createPgPricingConfigRepository } from '../../src/modules/payments/pg-pricing-config.repository.js';
import { createPgScholarshipRepository } from '../../src/modules/scholarships/pg-scholarship.repository.js';
import { createScholarshipService } from '../../src/modules/scholarships/scholarship.service.js';
import { createPaymentService } from '../../src/modules/payments/payment.service.js';
import { createDisciplineStaffing } from '../../src/modules/disciplines/discipline.staffing.js';
import { createPgTrialClassRepository } from '../../src/modules/trialclasses/pg-trial-class.repository.js';
import { createTrialClassService } from '../../src/modules/trialclasses/trial-class.service.js';
import { createPgRentalRepository } from '../../src/modules/rentals/pg-rental.repository.js';
import { createRentalService } from '../../src/modules/rentals/rental.service.js';
import { createPricingConfigService } from '../../src/modules/payments/pricing-config.service.js';
import { createPaymentIncomeSource } from '../../src/modules/reports/income.source.js';
import { createReportService } from '../../src/modules/reports/report.service.js';
import { createAccountStandingSource } from '../../src/modules/reports/standing.source.js';
import { enrollmentBody, medicalBody } from '../camp/enrollment.helpers.js';
import { createFakeFaceRepository, descriptor } from '../faces/helpers.js';
import { createTestUsers, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { routes } from '../authorization/routes.js';
import { usePostgres } from '../helpers/postgres.js';
import { storedAuditText } from './helpers.js';
import { fakeCategoryLookup } from '../members/helpers.js';

const TODAY = new Date('2026-10-05T15:00:00Z');
// The pricing configuration and the activity pauses live in PostgreSQL; the rest of the application still runs over temporary JSON files.
const db = usePostgres();

// Routes that are not reads but write nothing: they only compute a preview, or send an email and store nothing
// (no audit action fits a send; see docs/welcome-email.md).
// The face enrollment session routes hold a short-lived, in-memory session and store nothing: the face is saved, and audited,
// by the complete route, which has its own scenario.
const WRITES_NOTHING = [
  'POST /api/payments/preview',
  'POST /api/payments/enrollment-preview',
  'POST /api/notices/welcome/missing/email',
  'POST /api/faces/enrollments',
  'POST /api/faces/enrollments/missing/progress',
  'POST /api/faces/enrollments/missing/cancel',
  // Rewrites the standings read model, derived state like the deregistration records: no user decision, so no entry (RF-26).
  'POST /api/standings/refresh',
];

// Routes that write, but into their own record instead of the audit log. An entrance check is written to the
// entry log (access_entries) with who passed, how, the result and the staff member: that log is the record, and
// an audit entry per entrance would only repeat it as noise. A route may join this list only when it keeps such
// a record of its own and the reason is written here.
const SELF_LOGGING = ['POST /api/access/check', 'POST /api/faces/recognize'];

// Free text and personal data the scenarios send. None of it may reach the audit file.
const FORBIDDEN = ['Nota de la familia', 'Se mudó de ciudad', 'Cobro duplicado', 'Faltó vuelto', 'Nora Díaz', 'nora@club.test', 'Passw0rd-Long-1', 'Another-Pass-2', 'Tomasito', 'Pruebín', 'Tenant Secreto', '20999888777', '351 000 0000', 'REF-SECRETA-7', 'passwordHash', '3000000', '0.4242424242', 'Sintética', 'Calle Falsa', 'Tutora Inventada', 'Penicilina', '3825550001', 'protector solar'];

interface ApiResponse {
  status: number;
  body: { id?: string } & Record<string, unknown>;
}

interface Api {
  call(method: string, path: string, body?: unknown): Promise<ApiResponse>;
  entries(): Promise<AuditEntry[]>;
}

type Expected = Pick<AuditEntry, 'action' | 'entityType' | 'entityId' | 'changedFields'>;

interface Prepared {
  send(): Promise<ApiResponse>;
  expected(response: ApiResponse): Expected;
}

let sequence = 0;
const next = () => ++sequence;

async function createDiscipline(api: Api): Promise<string> {
  const { body } = await api.call('POST', '/api/disciplines', { name: `Disciplina ${next()}`, teacherIds: ['user-teacher'], leadTeacherId: 'user-teacher' });
  return body.id!;
}

function categoryBody(disciplineId: string) {
  return { disciplineId, name: `Categoria ${next()}`, minAge: 12, maxAge: 13, sortOrder: 1 };
}

async function createCategory(api: Api): Promise<{ id: string; disciplineId: string }> {
  const disciplineId = await createDiscipline(api);
  const { body } = await api.call('POST', '/api/member-categories', categoryBody(disciplineId));
  return { id: body.id!, disciplineId };
}

function memberBody(disciplineId: string, overrides: Record<string, unknown> = {}) {
  return {
    firstName: 'Lucía',
    lastName: 'Ríos',
    dni: String(30_000_000 + next()),
    birthDate: '1990-03-15',
    memberSince: '2015-02-01',
    whatsapp: '1155551234',
    disciplineIds: [disciplineId],
    consent: { form: 'virtual', textVersion: CURRENT_CONSENT_TEXT_VERSION, accepted: true },
    ...overrides,
  };
}

async function createMember(api: Api): Promise<{ id: string; body: ReturnType<typeof memberBody> }> {
  const body = memberBody(await createDiscipline(api));
  return { id: (await api.call('POST', '/api/members', body)).body.id!, body };
}

async function createPayment(api: Api): Promise<string> {
  const { id } = await createMember(api);
  const response = await api.call('POST', '/api/payments', { memberId: id, concepts: [{ kind: 'socialFee', period: '2026-10' }], method: 'cash', requestId: `request-${next()}` });
  expect(response.status).toBe(201);
  return response.body.id!;
}

// A discipline with a trial class price, so a trial class can be charged in it.
async function createTrialDiscipline(api: Api): Promise<string> {
  const { body } = await api.call('POST', '/api/disciplines', { name: `Disciplina ${next()}`, teacherIds: ['user-teacher'], leadTeacherId: 'user-teacher', trialClassPrice: 3500 });
  return body.id!;
}

async function chargeTrialClass(api: Api, disciplineId: string) {
  return api.call('POST', '/api/payments/trial-classes', { dni: String(30_000_000 + next()), firstName: 'Tomasito', lastName: 'Pruebín', disciplineId, method: 'cash', requestId: `request-${next()}` });
}

// Rental records. The tenant carries a name, a tax id and a contact, and the charge a bank reference, that must stay out of the audit log.
async function createSpace(api: Api): Promise<string> {
  return (await api.call('POST', '/api/rentals/spaces', { name: `Espacio ${next()}` })).body.id!;
}

async function createTenant(api: Api): Promise<string> {
  return (await api.call('POST', '/api/rentals/tenants', { name: `Tenant Secreto ${next()}`, taxId: '20-99988877-7', contact: '351 000 0000' })).body.id!;
}

async function createAgreement(api: Api): Promise<string> {
  const response = await api.call('POST', '/api/rentals/agreements', { tenantId: await createTenant(api), spaceId: await createSpace(api), monthlyAmount: 777777 });
  expect(response.status).toBe(201);
  return response.body.id!;
}

// The tenant and the space are created first, so that the charge is the only write the scenario sends.
async function rentalIds(api: Api) {
  return { tenantId: await createTenant(api), spaceId: await createSpace(api) };
}

function chargeRental(api: Api, ids: { tenantId: string; spaceId: string }) {
  return api.call('POST', '/api/rentals/charges', { ...ids, amount: 5000, period: '2026-10', method: 'transfer', transferReference: 'REF-SECRETA-7', requestId: `request-${next()}` });
}

async function createUser(api: Api): Promise<string> {
  const response = await api.call('POST', '/users', { name: 'Nora Díaz', email: `nora${next()}@club.test`, role: 'secretary', password: 'Passw0rd-Long-1' });
  expect(response.status).toBe(201);
  return response.body.id!;
}

// A camp enrollment carries a child's personal data, and its medical record health data; none may reach the log.
const campBody = () => enrollmentBody({ dni: String(50_000_000 + next()), consent: { guardianName: 'Tutora Inventada', givenOn: '2026-10-01' } });

async function createEnrollment(api: Api): Promise<string> {
  const response = await api.call('POST', '/api/camp/enrollments', campBody());
  expect(response.status).toBe(201);
  return response.body.id!;
}

const chargeCamp = (api: Api, enrollmentId: string) =>
  api.call('POST', '/api/camp/charges', { enrollmentId, discount: 'none', method: 'cash', requestId: `request-${next()}` });

const all = { kind: 'percent', value: 100 };
const scholarshipBody = () => ({ name: `Beca ${next()}`, coverage: { enrollment: all, socialFee: all, activityFee: all, carnetReplacement: all }, durationMonths: 12, surcharge: false });

async function createScholarshipType(api: Api): Promise<string> {
  const response = await api.call('POST', '/api/scholarships/types', scholarshipBody());
  expect(response.status).toBe(201);
  return response.body.id!;
}

async function grantScholarship(api: Api): Promise<{ id: string; memberId: string }> {
  const { id: memberId } = await createMember(api);
  const response = await api.call('POST', '/api/scholarships', { memberId, typeId: await createScholarshipType(api), from: '2026-10', note: 'Nota de la familia' });
  expect(response.status).toBe(201);
  return { id: response.body.id!, memberId };
}

const TARIFF = { enrollment: 1, socialFee: 2, activityFee: 3, carnetReplacement: 4 };

/** One successful call for every write route, with the entry it must leave. Keyed like the route matrix. */
const scenarios: Record<string, (api: Api) => Promise<Prepared>> = {
  'POST /users': async (api) => ({
    send: () => api.call('POST', '/users', { name: 'Nora Díaz', email: `nora${next()}@club.test`, role: 'secretary', password: 'Passw0rd-Long-1' }),
    expected: (response) => ({ action: 'create', entityType: 'user', entityId: response.body.id!, changedFields: [] }),
  }),
  'PATCH /users/missing': async (api) => {
    const id = await createUser(api);
    return {
      send: () => api.call('PATCH', `/users/${id}`, { name: 'Nora D.', password: 'Another-Pass-2' }),
      expected: () => ({ action: 'update', entityType: 'user', entityId: id, changedFields: ['name', 'password'] }),
    };
  },
  'DELETE /users/missing': async (api) => {
    const id = await createUser(api);
    return { send: () => api.call('DELETE', `/users/${id}`), expected: () => ({ action: 'deactivate', entityType: 'user', entityId: id, changedFields: [] }) };
  },
  'POST /api/members': async (api) => {
    const disciplineId = await createDiscipline(api);
    return {
      send: () => api.call('POST', '/api/members', memberBody(disciplineId)),
      expected: (response) => ({ action: 'create', entityType: 'member', entityId: response.body.id!, changedFields: [] }),
    };
  },
  'PUT /api/members/missing': async (api) => {
    const { id, body } = await createMember(api);
    return {
      send: () => api.call('PUT', `/api/members/${id}`, { ...body, whatsapp: '1155559999', lastName: 'Ríos Pérez' }),
      expected: () => ({ action: 'update', entityType: 'member', entityId: id, changedFields: ['lastName', 'whatsapp'] }),
    };
  },
  'POST /api/members/missing/deactivate': async (api) => {
    const { id } = await createMember(api);
    return {
      send: () => api.call('POST', `/api/members/${id}/deactivate`, { reason: 'Se mudó de ciudad' }),
      expected: () => ({ action: 'deactivate', entityType: 'member', entityId: id, changedFields: [] }),
    };
  },
  'POST /api/members/missing/reactivate': async (api) => {
    const { id } = await createMember(api);
    await api.call('POST', `/api/members/${id}/deactivate`, { reason: 'Se mudó de ciudad' });
    return { send: () => api.call('POST', `/api/members/${id}/reactivate`), expected: () => ({ action: 'reactivate', entityType: 'member', entityId: id, changedFields: [] }) };
  },
  // A member registered today always has a consent; the one to record is a member stored before RNF-09, so it is cleared first.
  'POST /api/members/missing/consent': async (api) => {
    const { id } = await createMember(api);
    await db.pool.query(
      'UPDATE members SET consent_form = NULL, consent_text_version = NULL, consent_given_on = NULL, consent_recorded_by = NULL, consent_recorded_at = NULL WHERE id = $1',
      [id],
    );
    return {
      send: () => api.call('POST', `/api/members/${id}/consent`, { form: 'paper', givenOn: '2026-09-20' }),
      expected: () => ({ action: 'update', entityType: 'member', entityId: id, changedFields: ['consent'] }),
    };
  },
  'POST /api/member-categories': async (api) => {
    const disciplineId = await createDiscipline(api);
    return {
      send: () => api.call('POST', '/api/member-categories', categoryBody(disciplineId)),
      expected: (response) => ({ action: 'create', entityType: 'member_category', entityId: response.body.id!, changedFields: [] }),
    };
  },
  'PUT /api/member-categories/missing': async (api) => {
    const { id, disciplineId } = await createCategory(api);
    return {
      send: () => api.call('PUT', `/api/member-categories/${id}`, categoryBody(disciplineId)),
      expected: () => ({ action: 'update', entityType: 'member_category', entityId: id, changedFields: ['name'] }),
    };
  },
  'POST /api/member-categories/missing/deactivate': async (api) => {
    const { id } = await createCategory(api);
    return {
      send: () => api.call('POST', `/api/member-categories/${id}/deactivate`),
      expected: () => ({ action: 'deactivate', entityType: 'member_category', entityId: id, changedFields: [] }),
    };
  },
  'POST /api/member-categories/missing/reactivate': async (api) => {
    const { id } = await createCategory(api);
    await api.call('POST', `/api/member-categories/${id}/deactivate`);
    return {
      send: () => api.call('POST', `/api/member-categories/${id}/reactivate`),
      expected: () => ({ action: 'reactivate', entityType: 'member_category', entityId: id, changedFields: [] }),
    };
  },
  'POST /api/disciplines': async (api) => ({
    send: () => api.call('POST', '/api/disciplines', { name: `Disciplina ${next()}`, teacherIds: ['user-teacher'], leadTeacherId: 'user-teacher' }),
    expected: (response) => ({ action: 'create', entityType: 'discipline', entityId: response.body.id!, changedFields: [] }),
  }),
  'PUT /api/disciplines/missing': async (api) => {
    const id = await createDiscipline(api);
    return {
      send: () => api.call('PUT', `/api/disciplines/${id}`, { name: `Renombrada ${next()}`, teacherIds: ['user-teacher'], leadTeacherId: 'user-teacher' }),
      expected: () => ({ action: 'update', entityType: 'discipline', entityId: id, changedFields: ['name'] }),
    };
  },
  'POST /api/disciplines/missing/deactivate': async (api) => {
    const id = await createDiscipline(api);
    return {
      send: () => api.call('POST', `/api/disciplines/${id}/deactivate`),
      expected: () => ({ action: 'deactivate', entityType: 'discipline', entityId: id, changedFields: [] }),
    };
  },
  'POST /api/disciplines/missing/reactivate': async (api) => {
    const id = await createDiscipline(api);
    await api.call('POST', `/api/disciplines/${id}/deactivate`);
    return {
      send: () => api.call('POST', `/api/disciplines/${id}/reactivate`),
      expected: () => ({ action: 'reactivate', entityType: 'discipline', entityId: id, changedFields: [] }),
    };
  },
  'POST /api/pricing/tariffs': async (api) => ({
    send: () => api.call('POST', '/api/pricing/tariffs', { effectiveFrom: '2027-03', ...TARIFF }),
    expected: () => ({ action: 'create', entityType: 'tariff', entityId: '2027-03', changedFields: [] }),
  }),
  'PUT /api/pricing/tariffs/2030-01': async (api) => {
    await api.call('POST', '/api/pricing/tariffs', { effectiveFrom: '2027-04', ...TARIFF });
    return {
      send: () => api.call('PUT', '/api/pricing/tariffs/2027-04', { ...TARIFF, socialFee: 99 }),
      expected: () => ({ action: 'update', entityType: 'tariff', entityId: '2027-04', changedFields: ['socialFee'] }),
    };
  },
  'DELETE /api/pricing/tariffs/2030-01': async (api) => {
    await api.call('POST', '/api/pricing/tariffs', { effectiveFrom: '2027-05', ...TARIFF });
    return { send: () => api.call('DELETE', '/api/pricing/tariffs/2027-05'), expected: () => ({ action: 'delete', entityType: 'tariff', entityId: '2027-05', changedFields: [] }) };
  },
  'PUT /api/pricing/surcharge-tiers': async (api) => ({
    send: () => api.call('PUT', '/api/pricing/surcharge-tiers', [{ fromDay: 1, amount: 0 }]),
    expected: () => ({ action: 'update', entityType: 'surcharge_tiers', entityId: 'surcharge_tiers', changedFields: ['surchargeTiers'] }),
  }),
  'PUT /api/pricing/proration-rule': async (api) => ({
    send: () => api.call('PUT', '/api/pricing/proration-rule', { afterDay: 20, feePercent: 50 }),
    expected: () => ({ action: 'update', entityType: 'proration_rule', entityId: 'proration_rule', changedFields: ['afterDay'] }),
  }),
  'PUT /api/pricing/class-pass-rule': async (api) => ({
    send: () => api.call('PUT', '/api/pricing/class-pass-rule', { lastDays: 4, disciplinePercent: 50 }),
    expected: () => ({ action: 'update', entityType: 'class_pass_rule', entityId: 'class_pass_rule', changedFields: ['lastDays'] }),
  }),
  'PUT /api/pricing/deregistration-threshold': async (api) => ({
    send: () => api.call('PUT', '/api/pricing/deregistration-threshold', { months: 3 }),
    expected: () => ({ action: 'update', entityType: 'deregistration_threshold', entityId: 'deregistration_threshold', changedFields: ['deregistrationThreshold'] }),
  }),
  'POST /api/payments': async (api) => {
    const { id } = await createMember(api);
    return {
      send: () => api.call('POST', '/api/payments', { memberId: id, concepts: [{ kind: 'socialFee', period: '2026-10' }], method: 'cash', requestId: `request-${next()}` }),
      expected: (response) => ({ action: 'create', entityType: 'payment', entityId: response.body.id!, changedFields: [] }),
    };
  },
  'POST /api/payments/members/missing/activity-pauses': async (api) => {
    const { id, body } = await createMember(api);
    return {
      send: () => api.call('POST', `/api/payments/members/${id}/activity-pauses`, { disciplineId: body.disciplineIds[0] }),
      expected: () => ({ action: 'create', entityType: 'activity_pause', entityId: id, changedFields: [] }),
    };
  },
  'DELETE /api/payments/members/missing/activity-pauses/missing': async (api) => {
    const { id, body } = await createMember(api);
    const disciplineId = body.disciplineIds[0];
    await api.call('POST', `/api/payments/members/${id}/activity-pauses`, { disciplineId });
    return {
      send: () => api.call('DELETE', `/api/payments/members/${id}/activity-pauses/${disciplineId}`),
      expected: () => ({ action: 'delete', entityType: 'activity_pause', entityId: id, changedFields: [] }),
    };
  },
  'POST /api/scholarships/types': async (api) => ({
    send: () => api.call('POST', '/api/scholarships/types', scholarshipBody()),
    expected: (response) => ({ action: 'create', entityType: 'scholarship_type', entityId: response.body.id!, changedFields: [] }),
  }),
  'PUT /api/scholarships/types/missing': async (api) => {
    const id = await createScholarshipType(api);
    return {
      send: () => api.call('PUT', `/api/scholarships/types/${id}`, { ...scholarshipBody(), surcharge: true }),
      expected: () => ({ action: 'update', entityType: 'scholarship_type', entityId: id, changedFields: ['name', 'surcharge'] }),
    };
  },
  'POST /api/scholarships/types/missing/deactivate': async (api) => {
    const id = await createScholarshipType(api);
    return {
      send: () => api.call('POST', `/api/scholarships/types/${id}/deactivate`),
      expected: () => ({ action: 'deactivate', entityType: 'scholarship_type', entityId: id, changedFields: [] }),
    };
  },
  'POST /api/scholarships/types/missing/reactivate': async (api) => {
    const id = await createScholarshipType(api);
    await api.call('POST', `/api/scholarships/types/${id}/deactivate`);
    return {
      send: () => api.call('POST', `/api/scholarships/types/${id}/reactivate`),
      expected: () => ({ action: 'reactivate', entityType: 'scholarship_type', entityId: id, changedFields: [] }),
    };
  },
  // A grant is keyed by its member's id, like a month without activity.
  'POST /api/scholarships': async (api) => {
    const { id } = await createMember(api);
    const typeId = await createScholarshipType(api);
    return {
      send: () => api.call('POST', '/api/scholarships', { memberId: id, typeId, from: '2026-10', note: 'Nota de la familia' }),
      expected: () => ({ action: 'create', entityType: 'member_scholarship', entityId: id, changedFields: [] }),
    };
  },
  'POST /api/scholarships/missing/end': async (api) => {
    const { id, memberId } = await grantScholarship(api);
    return {
      send: () => api.call('POST', `/api/scholarships/${id}/end`, { through: '2026-12' }),
      expected: () => ({ action: 'close', entityType: 'member_scholarship', entityId: memberId, changedFields: [] }),
    };
  },
  'POST /api/scholarships/missing/annul': async (api) => {
    const { id, memberId } = await grantScholarship(api);
    return {
      send: () => api.call('POST', `/api/scholarships/${id}/annul`),
      expected: () => ({ action: 'annul', entityType: 'member_scholarship', entityId: memberId, changedFields: [] }),
    };
  },
  'POST /api/payments/trial-classes': async (api) => {
    const disciplineId = await createTrialDiscipline(api);
    return {
      send: () => chargeTrialClass(api, disciplineId),
      expected: (response) => ({ action: 'create', entityType: 'trial_class', entityId: response.body.id!, changedFields: [] }),
    };
  },
  'POST /api/payments/trial-classes/missing/annul': async (api) => {
    const created = await chargeTrialClass(api, await createTrialDiscipline(api));
    const id = created.body.id!;
    return {
      send: () => api.call('POST', `/api/payments/trial-classes/${id}/annul`, { reason: 'Cobro duplicado' }),
      expected: () => ({ action: 'annul', entityType: 'trial_class', entityId: id, changedFields: [] }),
    };
  },
  'POST /api/rentals/spaces': async (api) => ({
    send: () => api.call('POST', '/api/rentals/spaces', { name: `Espacio ${next()}` }),
    expected: (response) => ({ action: 'create', entityType: 'rental_space', entityId: response.body.id!, changedFields: [] }),
  }),
  'PUT /api/rentals/spaces/missing': async (api) => {
    const id = await createSpace(api);
    return {
      send: () => api.call('PUT', `/api/rentals/spaces/${id}`, { name: `Espacio ${next()}` }),
      expected: () => ({ action: 'update', entityType: 'rental_space', entityId: id, changedFields: ['name'] }),
    };
  },
  'POST /api/rentals/spaces/missing/deactivate': async (api) => {
    const id = await createSpace(api);
    return { send: () => api.call('POST', `/api/rentals/spaces/${id}/deactivate`), expected: () => ({ action: 'deactivate', entityType: 'rental_space', entityId: id, changedFields: [] }) };
  },
  'POST /api/rentals/spaces/missing/reactivate': async (api) => {
    const id = await createSpace(api);
    await api.call('POST', `/api/rentals/spaces/${id}/deactivate`);
    return { send: () => api.call('POST', `/api/rentals/spaces/${id}/reactivate`), expected: () => ({ action: 'reactivate', entityType: 'rental_space', entityId: id, changedFields: [] }) };
  },
  'POST /api/rentals/tenants': async (api) => ({
    send: () => api.call('POST', '/api/rentals/tenants', { name: `Tenant Secreto ${next()}`, taxId: '20-99988877-7', contact: '351 000 0000' }),
    expected: (response) => ({ action: 'create', entityType: 'rental_tenant', entityId: response.body.id!, changedFields: [] }),
  }),
  'PUT /api/rentals/tenants/missing': async (api) => {
    const id = await createTenant(api);
    return {
      send: () => api.call('PUT', `/api/rentals/tenants/${id}`, { name: `Tenant Secreto ${next()}` }),
      expected: () => ({ action: 'update', entityType: 'rental_tenant', entityId: id, changedFields: ['contact', 'name', 'taxId'] }),
    };
  },
  'POST /api/rentals/tenants/missing/deactivate': async (api) => {
    const id = await createTenant(api);
    return { send: () => api.call('POST', `/api/rentals/tenants/${id}/deactivate`), expected: () => ({ action: 'deactivate', entityType: 'rental_tenant', entityId: id, changedFields: [] }) };
  },
  'POST /api/rentals/tenants/missing/reactivate': async (api) => {
    const id = await createTenant(api);
    await api.call('POST', `/api/rentals/tenants/${id}/deactivate`);
    return { send: () => api.call('POST', `/api/rentals/tenants/${id}/reactivate`), expected: () => ({ action: 'reactivate', entityType: 'rental_tenant', entityId: id, changedFields: [] }) };
  },
  'POST /api/rentals/agreements': async (api) => {
    const tenantId = await createTenant(api);
    const spaceId = await createSpace(api);
    return {
      send: () => api.call('POST', '/api/rentals/agreements', { tenantId, spaceId, monthlyAmount: 777777 }),
      expected: (response) => ({ action: 'create', entityType: 'rental_agreement', entityId: response.body.id!, changedFields: [] }),
    };
  },
  'PUT /api/rentals/agreements/missing': async (api) => {
    const id = await createAgreement(api);
    return {
      send: () => api.call('PUT', `/api/rentals/agreements/${id}`, { monthlyAmount: 888888 }),
      expected: () => ({ action: 'update', entityType: 'rental_agreement', entityId: id, changedFields: ['monthlyAmount'] }),
    };
  },
  'POST /api/rentals/agreements/missing/deactivate': async (api) => {
    const id = await createAgreement(api);
    return { send: () => api.call('POST', `/api/rentals/agreements/${id}/deactivate`), expected: () => ({ action: 'deactivate', entityType: 'rental_agreement', entityId: id, changedFields: [] }) };
  },
  'POST /api/rentals/agreements/missing/reactivate': async (api) => {
    const id = await createAgreement(api);
    await api.call('POST', `/api/rentals/agreements/${id}/deactivate`);
    return { send: () => api.call('POST', `/api/rentals/agreements/${id}/reactivate`), expected: () => ({ action: 'reactivate', entityType: 'rental_agreement', entityId: id, changedFields: [] }) };
  },
  'POST /api/rentals/charges': async (api) => {
    const ids = await rentalIds(api);
    return {
      send: () => chargeRental(api, ids),
      expected: (response) => ({ action: 'create', entityType: 'rental', entityId: response.body.id!, changedFields: [] }),
    };
  },
  'POST /api/rentals/charges/missing/annul': async (api) => {
    const id = (await chargeRental(api, await rentalIds(api))).body.id!;
    return {
      send: () => api.call('POST', `/api/rentals/charges/${id}/annul`, { reason: 'Cobro duplicado' }),
      expected: () => ({ action: 'annul', entityType: 'rental', entityId: id, changedFields: [] }),
    };
  },
  'PUT /api/camp/season': async (api) => ({
    send: () => api.call('PUT', '/api/camp/season', { ...DEFAULT_CAMP_SEASON, discounts: [] }),
    expected: () => ({ action: 'update', entityType: 'camp_season', entityId: 'camp_season', changedFields: ['discounts'] }),
  }),
  'POST /api/camp/enrollments': async (api) => ({
    send: () => api.call('POST', '/api/camp/enrollments', campBody()),
    expected: (response) => ({ action: 'create', entityType: 'camp_enrollment', entityId: response.body.id!, changedFields: [] }),
  }),
  'PUT /api/camp/enrollments/missing': async (api) => {
    const body = campBody();
    const id = (await api.call('POST', '/api/camp/enrollments', body)).body.id!;
    return {
      send: () => api.call('PUT', `/api/camp/enrollments/${id}`, { ...body, turno: 'afternoon' }),
      expected: () => ({ action: 'update', entityType: 'camp_enrollment', entityId: id, changedFields: ['turno'] }),
    };
  },
  'PUT /api/camp/enrollments/missing/medical': async (api) => {
    const id = await createEnrollment(api);
    return {
      send: () => api.call('PUT', `/api/camp/enrollments/${id}/medical`, medicalBody()),
      expected: () => ({ action: 'create', entityType: 'camp_medical_record', entityId: id, changedFields: [] }),
    };
  },
  'POST /api/camp/season/medical-purge': async (api) => {
    const id = await createEnrollment(api);
    await api.call('PUT', `/api/camp/enrollments/${id}/medical`, medicalBody());
    return {
      send: () => api.call('POST', '/api/camp/season/medical-purge', { confirm: true }),
      // Only the season and how many records: never whose they were.
      expected: () => ({ action: 'delete', entityType: 'camp_medical_purge', entityId: expect.stringMatching(/^2026-12-14_\d+$/), changedFields: [] }),
    };
  },
  'POST /api/camp/charges': async (api) => {
    const enrollmentId = await createEnrollment(api);
    return {
      send: () => chargeCamp(api, enrollmentId),
      expected: (response) => ({ action: 'create', entityType: 'camp_charge', entityId: response.body.id!, changedFields: [] }),
    };
  },
  'POST /api/camp/charges/missing/annul': async (api) => {
    const id = (await chargeCamp(api, await createEnrollment(api))).body.id!;
    return {
      send: () => api.call('POST', `/api/camp/charges/${id}/annul`, { reason: 'Cobro duplicado' }),
      expected: () => ({ action: 'annul', entityType: 'camp_charge', entityId: id, changedFields: [] }),
    };
  },
  'POST /api/payments/missing/annul': async (api) => {
    const id = await createPayment(api);
    return {
      send: () => api.call('POST', `/api/payments/${id}/annul`, { reason: 'Cobro duplicado' }),
      expected: () => ({ action: 'annul', entityType: 'payment', entityId: id, changedFields: [] }),
    };
  },
  'POST /api/cashcount': async (api) => ({
    send: () => api.call('POST', '/api/cashcount', { countedCash: 0, varianceNote: 'Faltó vuelto' }),
    expected: (response) => ({ action: 'close', entityType: 'cash_count', entityId: response.body.id!, changedFields: [] }),
  }),
  'POST /api/expenses': async (api) => ({
    send: () => api.call('POST', '/api/expenses', { date: '2026-10-05', amount: 3000, category: 'other', description: 'Compra de librería' }),
    expected: (response) => ({ action: 'create', entityType: 'expense', entityId: response.body.id!, changedFields: [] }),
  }),
  'POST /api/backups': async (api) => ({
    send: () => api.call('POST', '/api/backups'),
    expected: (response) => ({ action: 'create', entityType: 'backup', entityId: response.body.name as string, changedFields: [] }),
  }),
  'PUT /api/faces/missing': async (api) => {
    const { id } = await createMember(api);
    return {
      send: () => api.call('PUT', `/api/faces/${id}`, { descriptor: descriptor(), consent: true }),
      expected: () => ({ action: 'create', entityType: 'face_profile', entityId: id, changedFields: [] }),
    };
  },
  'DELETE /api/faces/missing': async (api) => {
    const { id } = await createMember(api);
    await api.call('PUT', `/api/faces/${id}`, { descriptor: descriptor(), consent: true });
    return { send: () => api.call('DELETE', `/api/faces/${id}`), expected: () => ({ action: 'delete', entityType: 'face_profile', entityId: id, changedFields: [] }) };
  },
  // The public screen delivers the descriptor of a session opened for the member: one entry, like the in-window enrollment.
  'POST /api/faces/enrollments/missing/complete': async (api) => {
    const { id } = await createMember(api);
    const opened = await api.call('POST', '/api/faces/enrollments', { memberId: id, consent: true });
    const sessionId = (opened.body.session as { id: string }).id;
    return {
      send: () => api.call('POST', `/api/faces/enrollments/${sessionId}/complete`, { descriptor: descriptor() }),
      expected: () => ({ action: 'create', entityType: 'face_profile', entityId: id, changedFields: [] }),
    };
  },
};

const servers: Server[] = [];
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (servers.length > 0) await new Promise<void>((resolve) => servers.pop()!.close(() => resolve()));
  while (cleanups.length > 0) await cleanups.pop()!();
});

/** The whole application over temporary files, wired like server.ts, sharing one audit service. */
async function startApp(failingAudit = false) {
  const users = await createTestUsers(undefined, db.pool);
  const dir = await mkdtemp(join(tmpdir(), 'audit-coverage-'));
  cleanups.push(users.cleanup, () => rm(dir, { recursive: true, force: true }));
  const now = () => TODAY;
  const userRepository = users.repository;
  const failing: AuditRepository = { append: async () => { throw new Error('audit disk full'); }, list: async () => [] };
  const auditService = createAuditService({
    repository: failingAudit ? failing : createPgAuditRepository(db.pool),
    actors: { find: (id) => userRepository.findById(id) },
    now,
  });
  const disciplineService = createDisciplineService({ repository: createPgDisciplineRepository(db.pool), audit: auditService, now });
  const memberCategoryService = createAgeCategoryService({ repository: createPgAgeCategoryRepository(db.pool), disciplineLookup: disciplineService, audit: auditService, now });
  const membershipService = createMembershipService({ repository: createPgMembershipRepository(db.pool), now });
  const memberService = createMemberService({ categoryLookup: fakeCategoryLookup(),
    repository: createPgMemberRepository(db.pool),
    disciplineLookup: disciplineService,
    disciplineHistory: { onDisciplinesChanged: (memberId, disciplineIds, date) => membershipService.syncMember(memberId, disciplineIds, date) },
    audit: auditService,
    now,
  });
  const pricingConfigService = createPricingConfigService({ repository: createPgPricingConfigRepository(db.pool), audit: auditService, now });
  const campSeasonService = createCampSeasonService({ repository: createPgCampSeasonRepository(db.pool), audit: auditService });
  const campEnrollmentRepository = createPgCampEnrollmentRepository(db.pool);
  const campEnrollmentService = createCampEnrollmentService({ repository: campEnrollmentRepository, seasons: campSeasonService, members: memberService, audit: auditService, now });
  const campMedicalService = createCampMedicalService({ repository: createPgCampMedicalRepository(db.pool), enrollments: campEnrollmentRepository, seasons: campSeasonService, audit: auditService, now });
  const campChargeService = createCampChargeService({ repository: createPgCampChargeRepository(db.pool), enrollments: campEnrollmentRepository, seasons: campSeasonService, members: memberService, audit: auditService, now });
  const paymentRepository = createPgPaymentRepository(db.pool);
  const trialClassRepository = createPgTrialClassRepository(db.pool);
  const rentalRepository = createPgRentalRepository(db.pool);
  const rentalService = createRentalService({ repository: rentalRepository, audit: auditService, now });
  const trialClassService = createTrialClassService({ repository: trialClassRepository, disciplines: createDisciplineStaffing({ disciplines: disciplineService, users: userRepository }), audit: auditService, now });
  const paymentService = createPaymentService({ activityPauses: createPgActivityPauseRepository(db.pool), repository: paymentRepository, members: memberService, memberships: membershipService, pricing: pricingConfigService, audit: auditService, now });
  const scholarshipService = createScholarshipService({ repository: createPgScholarshipRepository(db.pool), members: memberService, pricing: pricingConfigService, audit: auditService, now });
  const standing = createAccountStandingSource({ members: memberService, memberships: membershipService, payments: paymentRepository, pricing: pricingConfigService });
  const reportService = createReportService({ income: createPaymentIncomeSource(paymentRepository), standing, members: memberService, disciplines: disciplineService });
  const cashCountService = createCashCountService({ repository: createPgCashCountRepository(db.pool), revenue: reportService, audit: auditService, now });
  const expenseService = createExpenseService({ repository: createPgExpenseRepository(db.pool), audit: auditService, now });
  // One real source file; the clock is fixed, so a second copy in the same second is refused.
  await writeFile(join(dir, 'sample.json'), '[]');
  // A configured destination must exist before a copy.
  await mkdir(join(dir, 'backups'));
  const backupService = createBackupService({
    sources: [{ name: 'sample.json', path: join(dir, 'sample.json') }],
    destination: join(dir, 'backups'),
    isDefaultDestination: false,
    audit: auditService,
    now,
  });
  const faceService = createFaceService({
    repository: createFakeFaceRepository().repository,
    members: memberService,
    access: { checkMember: async () => ({ result: 'red', reason: 'not_found' }) },
    audit: auditService,
    now,
  });
  const faceEnrollment = createFaceEnrollmentService({ members: memberService, faces: faceService, display: { publish: () => undefined, publicScreenCount: () => 1 }, now });
  const server = await listenOnFetchSafePort(createApp({
    ...users.app,
    memberService,
    memberCategoryService,
    disciplineService,
    membershipService,
    pricingConfigService,
    paymentService,
    scholarshipService,
    trialClassService,
    rentalService,
    campSeasonService,
    campEnrollmentService,
    campMedicalService,
    campChargeService,
    reportService,
    cashCountService,
    expenseService,
    backupService,
    faceService,
    faceEnrollment,
    auditService,
  }));
  servers.push(server);
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const cookie = await signIn(baseUrl, 'head_secretary');
  const call: Api['call'] = async (method, path, body) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { 'content-type': 'application/json', cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : {} };
  };
  const api: Api = { call, entries: async () => ((await call('GET', '/api/audit')).body as unknown as { entries: AuditEntry[] }).entries };
  return { api, userId: 'user-head_secretary' };
}

describe('audit coverage of the write routes', () => {
  const writeRoutes = routes.filter(([method]) => method !== 'GET').map(([method, path]) => `${method} ${path}`);

  it('has a scenario for every write route in the route matrix, so a new route cannot skip the audit', () => {
    const audited = writeRoutes.filter((route) => !WRITES_NOTHING.includes(route) && !SELF_LOGGING.includes(route));
    expect(Object.keys(scenarios).sort()).toEqual(audited.sort());
    for (const route of [...WRITES_NOTHING, ...SELF_LOGGING]) expect(writeRoutes).toContain(route);
    // A route cannot be exempt from the audit and also have an audited scenario.
    for (const route of [...WRITES_NOTHING, ...SELF_LOGGING]) expect(Object.keys(scenarios)).not.toContain(route);
  });

  it.each(Object.keys(scenarios))('%s leaves exactly one entry naming the actor and the record, and a failed call leaves none', async (route) => {
    const { api } = await startApp();
    const prepared = await scenarios[route]!(api);
    const before = await api.entries();

    const response = await prepared.send();
    expect(response.status, JSON.stringify(response.body)).toBeLessThan(300);
    const after = await api.entries();
    expect(after).toHaveLength(before.length + 1);
    expect(after[0]).toMatchObject({ ...prepared.expected(response), actor: { id: 'user-head_secretary', name: 'Test head_secretary', role: 'head_secretary' } });
    expect(after.slice(1)).toEqual(before);

    const [method, path] = route.split(' ') as [string, string];
    const failed = await api.call(method, path, method === 'GET' || method === 'DELETE' ? undefined : {});
    expect(failed.status).toBeGreaterThanOrEqual(400);
    expect(await api.entries()).toEqual(after);
  });

  it('keeps the change and logs an error when the audit write fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { api } = await startApp(true);
    for (const [route, scenario] of Object.entries(scenarios)) {
      const prepared = await scenario(api);
      const response = await prepared.send();
      expect(response.status, route).toBeLessThan(300);
    }
    expect(error.mock.calls.length).toBeGreaterThanOrEqual(Object.keys(scenarios).length);
    // The members created while the audit was failing are still there.
    expect((await api.call('GET', '/api/members')).body).not.toHaveLength(0);
    // Every write route has a scenario, so the loop grows with the API: the default 5 s is too tight under load.
  }, 30_000);

  it('never stores reasons, notes, passwords, hashes, names, emails or DNIs', async () => {
    const { api } = await startApp();
    for (const scenario of Object.values(scenarios)) await (await scenario(api)).send();
    const stored = await storedAuditText(db.pool);
    expect(JSON.parse(stored).length).toBeGreaterThan(Object.keys(scenarios).length);
    for (const forbidden of FORBIDDEN) expect(stored, forbidden).not.toContain(forbidden);
  }, 30_000);

  it('records a repeated payment request once, because the replay writes nothing', async () => {
    const { api } = await startApp();
    const { id } = await createMember(api);
    const body = { memberId: id, concepts: [{ kind: 'socialFee', period: '2026-10' }], method: 'cash', requestId: 'request-replay-1' };
    const first = await api.call('POST', '/api/payments', body);
    const before = await api.entries();
    const replay = await api.call('POST', '/api/payments', body);
    expect(replay.body.id).toBe(first.body.id);
    expect(await api.entries()).toEqual(before);
  });

  it('records only the fields a member update changed, never system timestamps', async () => {
    const { api } = await startApp();
    const { id, body } = await createMember(api);
    await api.call('PUT', `/api/members/${id}`, body);
    expect((await api.entries())[0]).toMatchObject({ action: 'update', entityId: id, changedFields: [] });
  });
});
