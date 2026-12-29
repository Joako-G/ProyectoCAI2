import type pg from 'pg';
import { receiptCounter } from '../../database/receipt-counter.js';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import { ConflictError } from '../../shared/errors.js';
import { withoutRowData } from './camp-database-error.js';
import type { CampChargeRepository, CampChargeTransaction } from './camp-charge.repository.js';
import type { CampCharge, CampChargeAnnulment } from './camp-charge.types.js';
import { lockCampEnrollment } from './pg-camp-enrollment.repository.js';

type CampChargeRow = Omit<CampCharge, 'createdAt' | 'annulment' | 'discountName'> & { createdAt: Date; annulment: CampChargeAnnulment | null; discountName: string | null };

// Dates leave the database as text so a club date never passes through a JavaScript Date and its time zone.
const COLUMNS = `id, receipt_number AS "receiptNumber", request_id AS "requestId", enrollment_id AS "enrollmentId", child_name AS "childName",
  dni, modality, modality_name AS "modalityName", turno, starts_on::text AS "startsOn", ends_on::text AS "endsOn", list_price AS "listPrice", discount, discount_name AS "discountName",
  discount_amount AS "discountAmount", amount, method, charge_date::text AS date, created_by AS "createdBy", created_at AS "createdAt", annulment`;

// An absent value is left out (not undefined) so a record reads back exactly as the service built it.
function toCharge({ annulment, discountName, createdAt, ...rest }: CampChargeRow): CampCharge {
  return { ...rest, ...(discountName !== null && { discountName }), createdAt: createdAt.toISOString(), ...(annulment ? { annulment } : {}) };
}

async function select(client: Queryable, clause: string, values: unknown[] = []): Promise<CampCharge[]> {
  const { rows } = await client.query<CampChargeRow>(`SELECT ${COLUMNS} FROM camp_charges ${clause}`, values);
  return rows.map(toCharge);
}

const REQUEST_ID_INDEX = 'camp_charges_request_id_live';

function transactionOn(client: pg.PoolClient): CampChargeTransaction {
  return {
    lockEnrollment: (id) => lockCampEnrollment(client, id),
    findByRequestId: async (requestId) => (await select(client, 'WHERE request_id = $1 AND annulment IS NULL', [requestId]))[0],
    hasLiveCharge: async (enrollmentId) => (await select(client, 'WHERE enrollment_id = $1 AND annulment IS NULL', [enrollmentId])).length > 0,
    nextReceiptNumber: () => receiptCounter.next(client),
    async insert(c) {
      const values = [
        c.id, c.receiptNumber, c.requestId, c.enrollmentId, c.childName, c.dni, c.modality, c.modalityName, c.turno, c.startsOn, c.endsOn, c.listPrice,
        c.discount, c.discountName ?? null, c.discountAmount, c.amount, c.method, c.date, c.createdBy, c.createdAt, c.annulment ? JSON.stringify(c.annulment) : null,
      ];
      try {
        await client.query(
          `INSERT INTO camp_charges (id, receipt_number, request_id, enrollment_id, child_name, dni, modality, modality_name, turno, starts_on, ends_on, list_price,
             discount, discount_name, discount_amount, amount, method, charge_date, created_by, created_at, annulment)
           VALUES (${values.map((_value, index) => `$${index + 1}`).join(', ')})`,
          values,
        );
      } catch (error) {
        // Two enrollments were charged with the same key at once: the first to commit owns it.
        if ((error as { code?: string }).code === '23505' && (error as { constraint?: string }).constraint === REQUEST_ID_INDEX) {
          throw new ConflictError('Request id was already used for a different camp charge');
        }
        throw error;
      }
    },
    lockForAnnulment: async (id) => (await select(client, 'WHERE id = $1 FOR UPDATE', [id]))[0],
    async annul(id, annulment) {
      const { rows } = await client.query<CampChargeRow>(`UPDATE camp_charges SET annulment = $2::jsonb WHERE id = $1 RETURNING ${COLUMNS}`, [id, JSON.stringify(annulment)]);
      return toCharge(rows[0]!);
    },
  };
}

/**
 * Camp charges live in PostgreSQL (migrations 211 and 214). A charge is one transaction: the enrollment's row lock, the replay
 * and single-charge checks, the insert and the receipt number from the shared counter commit together.
 */
export function createPgCampChargeRepository(pool: pg.Pool): CampChargeRepository {
  return {
    list: () => select(pool, 'ORDER BY seq'),
    find: async (id) => (await select(pool, 'WHERE id = $1', [id]))[0],
    inTransaction: (work) => withoutRowData(() => withTransaction(pool, (client) => work(transactionOn(client)))),
  };
}
