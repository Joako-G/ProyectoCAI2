import type pg from 'pg';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import { NotFoundError } from '../../shared/errors.js';
import { withoutRowData } from './camp-database-error.js';
import type { CampMedicalRepository } from './camp-medical.repository.js';
import type { CampMedicalRecord } from './camp-medical.types.js';

/** Column and property of every value, in one order for the read and the write. */
const FIELDS = [
  ['enrollment_id', 'enrollmentId'],
  ['blood_type', 'bloodType'],
  ['allergic', 'allergic'],
  ['allergy_detail', 'allergyDetail'],
  ['asthmatic', 'asthmatic'],
  ['epileptic', 'epileptic'],
  ['heart_condition', 'heartCondition'],
  ['heart_condition_detail', 'heartConditionDetail'],
  ['joint_bone_condition', 'jointBoneCondition'],
  ['joint_bone_condition_detail', 'jointBoneConditionDetail'],
  ['eating_disorder', 'eatingDisorder'],
  ['eating_disorder_detail', 'eatingDisorderDetail'],
  ['health_recommendations', 'healthRecommendations'],
  ['takes_medication', 'takesMedication'],
  ['medication_detail', 'medicationDetail'],
  ['signed_by', 'signedBy'],
  ['updated_by', 'updatedBy'],
  ['updated_at', 'updatedAt'],
] as const satisfies ReadonlyArray<readonly [string, keyof CampMedicalRecord]>;

const COLUMNS = FIELDS.map(([column]) => column).join(', ');
const SELECT = `SELECT ${FIELDS.map(([column, property]) => `${column} AS "${property}"`).join(', ')}
  FROM camp_medical_records WHERE enrollment_id = $1`;

type Row = Omit<CampMedicalRecord, 'updatedAt'> & { updatedAt: Date };

async function read(client: Queryable, enrollmentId: string): Promise<CampMedicalRecord | undefined> {
  const { rows } = await client.query<Row>(SELECT, [enrollmentId]);
  return rows[0] ? { ...rows[0], updatedAt: rows[0].updatedAt.toISOString() } : undefined;
}

/** Medical records live in their own table (migration 210), so they can be deleted without their enrollments. */
export function createPgCampMedicalRepository(pool: pg.Pool): CampMedicalRepository {
  return {
    find: (enrollmentId) => read(pool, enrollmentId),
    save: (record) =>
      withoutRowData(() =>
        withTransaction(pool, async (client) => {
          // The enrollment's row lock serializes the writes of its record, also the first one.
          const enrollment = await client.query('SELECT 1 FROM camp_enrollments WHERE id = $1 FOR UPDATE', [record.enrollmentId]);
          if (!enrollment.rowCount) throw new NotFoundError('Camp enrollment not found');
          const previous = await read(client, record.enrollmentId);
          await client.query(
            `INSERT INTO camp_medical_records (${COLUMNS}) VALUES (${FIELDS.map((_, index) => `$${index + 1}`).join(', ')})
             ON CONFLICT (enrollment_id) DO UPDATE SET ${FIELDS.slice(1).map(([column]) => `${column} = EXCLUDED.${column}`).join(', ')}`,
            FIELDS.map(([, property]) => record[property]),
          );
          return previous;
        }),
      ),
  };
}
