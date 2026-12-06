import type pg from 'pg';
import { receiptCounter } from '../../database/receipt-counter.js';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import { ConflictError } from '../../shared/errors.js';
import type { PaymentMethod } from '../payments/payment.types.js';
import type { TrialClassRepository, TrialClassTransaction } from './trial-class.repository.js';
import type { TrialClass, TrialClassAnnulment } from './trial-class.types.js';

interface TrialClassRow {
  id: string;
  receiptNumber: number;
  requestId: string;
  dni: string;
  firstName: string;
  lastName: string;
  disciplineId: string;
  disciplineName: string;
  teacherId: string | null;
  teacherName: string;
  amount: number;
  method: PaymentMethod;
  date: string;
  createdBy: string;
  createdAt: Date;
  annulment: TrialClassAnnulment | null;
}

// Dates leave the database as text so a club date never passes through a JavaScript Date and its time zone.
const COLUMNS = `id, receipt_number AS "receiptNumber", request_id AS "requestId", dni, first_name AS "firstName", last_name AS "lastName",
  discipline_id AS "disciplineId", discipline_name AS "disciplineName", teacher_id AS "teacherId", teacher_name AS "teacherName",
  amount, method, trial_date::text AS date, created_by AS "createdBy", created_at AS "createdAt", annulment`;

// The annulment is left out (not undefined) so a record reads back exactly as the service built it.
function toTrialClass(row: TrialClassRow): TrialClass {
  const { annulment, createdAt, ...rest } = row;
  return { ...rest, createdAt: createdAt.toISOString(), ...(annulment ? { annulment } : {}) };
}

const REQUEST_ID_INDEX = 'trial_classes_request_id_live';

function transactionOn(client: pg.PoolClient): TrialClassTransaction {
  const query = <T extends pg.QueryResultRow>(text: string, values: unknown[] = []) => client.query<T>(text, values);
  return {
    async lockPerson(dni, disciplineId) {
      // Held until COMMIT or ROLLBACK. It also serializes the first charge of a person, when there is no row to lock.
      await query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`trialclasses:person:${dni}:${disciplineId}`]);
    },
    async findByRequestId(requestId) {
      const { rows } = await query<TrialClassRow>(`SELECT ${COLUMNS} FROM trial_classes WHERE request_id = $1 AND annulment IS NULL`, [requestId]);
      return rows[0] ? toTrialClass(rows[0]) : undefined;
    },
    async countLive(dni, disciplineId) {
      const { rows } = await query<{ total: number }>(
        'SELECT count(*)::int AS total FROM trial_classes WHERE dni = $1 AND discipline_id = $2 AND annulment IS NULL',
        [dni, disciplineId],
      );
      return rows[0]!.total;
    },
    nextReceiptNumber: () => receiptCounter.next(client),
    async insert(trialClass) {
      try {
        await query(
          `INSERT INTO trial_classes (id, receipt_number, request_id, dni, first_name, last_name, discipline_id, discipline_name, teacher_id, teacher_name,
             amount, method, trial_date, created_by, created_at, annulment)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb)`,
          [
            trialClass.id,
            trialClass.receiptNumber,
            trialClass.requestId,
            trialClass.dni,
            trialClass.firstName,
            trialClass.lastName,
            trialClass.disciplineId,
            trialClass.disciplineName,
            trialClass.teacherId,
            trialClass.teacherName,
            trialClass.amount,
            trialClass.method,
            trialClass.date,
            trialClass.createdBy,
            trialClass.createdAt,
            trialClass.annulment ? JSON.stringify(trialClass.annulment) : null,
          ],
        );
      } catch (error) {
        // Two people sent the same key at once: the first to commit owns it, as a sequential retry would find.
        if ((error as { code?: string }).code === '23505' && (error as { constraint?: string }).constraint === REQUEST_ID_INDEX) {
          throw new ConflictError('Request id was already used for a different trial class');
        }
        throw error;
      }
    },
    async lockForAnnulment(id) {
      const { rows } = await query<TrialClassRow>(`SELECT ${COLUMNS} FROM trial_classes WHERE id = $1 FOR UPDATE`, [id]);
      return rows[0] ? toTrialClass(rows[0]) : undefined;
    },
    async annul(id, annulment) {
      const { rows } = await query<TrialClassRow>(`UPDATE trial_classes SET annulment = $2::jsonb WHERE id = $1 RETURNING ${COLUMNS}`, [id, JSON.stringify(annulment)]);
      return toTrialClass(rows[0]!);
    },
  };
}

/**
 * Trial classes live in PostgreSQL (migration 104). A charge is one transaction: the person's advisory lock, the
 * request replay and limit checks, the insert and the receipt number from the shared counter commit together.
 */
export function createPgTrialClassRepository(pool: pg.Pool): TrialClassRepository {
  return {
    async list() {
      const { rows } = await (pool as Queryable).query<TrialClassRow>(`SELECT ${COLUMNS} FROM trial_classes ORDER BY seq`);
      return rows.map(toTrialClass);
    },
    inTransaction: (work) => withTransaction(pool, (client) => work(transactionOn(client))),
  };
}
