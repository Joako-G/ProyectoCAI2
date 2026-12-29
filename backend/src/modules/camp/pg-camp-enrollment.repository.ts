import type pg from 'pg';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import { withoutRowData } from './camp-database-error.js';
import type { CampEnrollmentRepository, CampEnrollmentTransaction } from './camp-enrollment.repository.js';
import type { CampEnrollment, CampTurno, PickupPerson } from './camp-enrollment.types.js';

interface CampEnrollmentRow {
  id: string;
  firstName: string;
  lastName: string;
  dni: string;
  birthDate: string;
  address: string;
  ownPhone: string | null;
  fatherPhone: string | null;
  motherPhone: string | null;
  email: string | null;
  turno: CampTurno;
  modality: string;
  modalityName: string;
  startsOn: string;
  endsOn: string;
  memberId: string | null;
  pickupPersons: PickupPerson[];
  guardianName: string;
  consentGivenOn: string;
  consentRecordedBy: string;
  consentRecordedAt: Date;
  medicalPurgedAt: Date | null;
  createdBy: string;
  createdAt: Date;
}

// Dates leave the database as text so a club date never passes through a JavaScript Date and its time zone.
const SELECT = `SELECT id, first_name AS "firstName", last_name AS "lastName", dni, birth_date::text AS "birthDate", address,
    own_phone AS "ownPhone", father_phone AS "fatherPhone", mother_phone AS "motherPhone", email, turno, modality, modality_name AS "modalityName",
    starts_on::text AS "startsOn", ends_on::text AS "endsOn", member_id AS "memberId", pickup_persons AS "pickupPersons",
    guardian_name AS "guardianName", consent_given_on::text AS "consentGivenOn", consent_recorded_by AS "consentRecordedBy",
    consent_recorded_at AS "consentRecordedAt", medical_purged_at AS "medicalPurgedAt", created_by AS "createdBy", created_at AS "createdAt"
  FROM camp_enrollments`;

// Absent optional values are left out (not null), so a record reads back exactly as the service built it.
function toEnrollment(row: CampEnrollmentRow): CampEnrollment {
  const { ownPhone, fatherPhone, motherPhone, email, memberId, pickupPersons, guardianName, consentGivenOn, consentRecordedBy, consentRecordedAt, medicalPurgedAt, createdAt, ...rest } = row;
  return {
    ...rest,
    ...(ownPhone !== null && { ownPhone }),
    ...(fatherPhone !== null && { fatherPhone }),
    ...(motherPhone !== null && { motherPhone }),
    ...(email !== null && { email }),
    ...(memberId !== null && { memberId }),
    // jsonb does not keep the order of the keys, and the audit compares the stored list with the new one.
    pickupPersons: pickupPersons.map(({ fullName, dni, relationship }) => ({ fullName, dni, relationship })),
    consent: { guardianName, givenOn: consentGivenOn, recordedBy: consentRecordedBy, recordedAt: consentRecordedAt.toISOString() },
    ...(medicalPurgedAt !== null && { medicalPurgedAt: medicalPurgedAt.toISOString() }),
    createdAt: createdAt.toISOString(),
  };
}

// The values an update may change, in the order of DATA_COLUMNS.
const DATA_COLUMNS = `first_name, last_name, dni, birth_date, address, own_phone, father_phone, mother_phone, email, turno, modality, modality_name,
  starts_on, ends_on, member_id, pickup_persons`;

const dataValues = (e: CampEnrollment): unknown[] => [
  e.firstName, e.lastName, e.dni, e.birthDate, e.address, e.ownPhone ?? null, e.fatherPhone ?? null, e.motherPhone ?? null,
  e.email ?? null, e.turno, e.modality, e.modalityName, e.startsOn, e.endsOn, e.memberId ?? null, JSON.stringify(e.pickupPersons),
];

/** `$from, ...` for `count` values. */
const placeholders = (from: number, count: number) => Array.from({ length: count }, (_, index) => `$${from + index}`).join(', ');

async function select(client: Queryable, clause: string, values: unknown[] = []): Promise<CampEnrollment[]> {
  const { rows } = await client.query<CampEnrollmentRow>(`${SELECT} ${clause}`, values);
  return rows.map(toEnrollment);
}

/** Locks the enrollment until the caller's transaction ends; a charge and a change of the enrollment wait for each other. */
export async function lockCampEnrollment(client: Queryable, id: string): Promise<CampEnrollment | undefined> {
  return (await select(client, 'WHERE id = $1 FOR UPDATE', [id]))[0];
}

function transactionOn(client: pg.PoolClient): CampEnrollmentTransaction {
  return {
    async lockDni(dni) {
      // Held until COMMIT or ROLLBACK. It also serializes the first enrollment of a DNI, when there is no row to lock.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`camp:dni:${dni}`]);
    },
    listByDni: (dni) => select(client, 'WHERE dni = $1 ORDER BY starts_on', [dni]),
    lockById: (id) => lockCampEnrollment(client, id),
    async hasLiveCharge(enrollmentId) {
      const { rowCount } = await client.query('SELECT 1 FROM camp_charges WHERE enrollment_id = $1 AND annulment IS NULL', [enrollmentId]);
      return (rowCount ?? 0) > 0;
    },
    async insert(e) {
      const values = [e.id, ...dataValues(e), e.consent.guardianName, e.consent.givenOn, e.consent.recordedBy, e.consent.recordedAt, e.createdBy, e.createdAt];
      await client.query(
        `INSERT INTO camp_enrollments (id, ${DATA_COLUMNS}, guardian_name, consent_given_on, consent_recorded_by, consent_recorded_at, created_by, created_at)
         VALUES (${placeholders(1, values.length)})`,
        values,
      );
    },
    async update(e) {
      const values = dataValues(e);
      await client.query(`UPDATE camp_enrollments SET (${DATA_COLUMNS}) = (${placeholders(2, values.length)}) WHERE id = $1`, [e.id, ...values]);
    },
  };
}

/** Camp enrollments live in PostgreSQL (migrations 210 and 214). */
export function createPgCampEnrollmentRepository(pool: pg.Pool): CampEnrollmentRepository {
  return {
    list: () => select(pool, 'ORDER BY created_at, id'),
    find: async (id) => (await select(pool, 'WHERE id = $1', [id]))[0],
    inTransaction: (work) => withoutRowData(() => withTransaction(pool, (client) => work(transactionOn(client)))),
  };
}
