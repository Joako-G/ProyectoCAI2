import type pg from 'pg';
import { receiptCounter } from '../../database/receipt-counter.js';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import { ConflictError } from '../../shared/errors.js';
import type { ChargeLine, FirstTimeRegistration } from './charge.types.js';
import type { PaymentRepository, PaymentTransaction } from './payment.repository.js';
import type { Payment, PaymentAnnulment, PaymentMethod } from './payment.types.js';

interface PaymentRow {
  id: string;
  receiptNumber: number;
  memberId: string;
  method: PaymentMethod;
  paymentDate: string;
  lines: ChargeLine[];
  total: number;
  registration: FirstTimeRegistration | null;
  createdBy: string;
  createdAt: Date;
  requestId: string | null;
  annulment: PaymentAnnulment | null;
}

// Dates leave the database as text so a club date never passes through a JavaScript Date and its time zone.
const COLUMNS = `id, receipt_number AS "receiptNumber", member_id AS "memberId", method, payment_date::text AS "paymentDate",
  lines, total, registration, created_by AS "createdBy", created_at AS "createdAt", request_id AS "requestId", annulment`;

// Optional fields are left out (not undefined) so a payment reads back exactly as the service built it.
function toPayment(row: PaymentRow): Payment {
  const { registration, requestId, annulment, createdAt, ...rest } = row;
  return {
    ...rest,
    createdAt: createdAt.toISOString(),
    ...(registration ? { registration } : {}),
    ...(requestId === null ? {} : { requestId }),
    ...(annulment ? { annulment } : {}),
  };
}

const REQUEST_ID_INDEX = 'payments_request_id_live';

function transactionOn(client: pg.PoolClient): PaymentTransaction {
  const query = <T extends pg.QueryResultRow>(text: string, values: unknown[] = []) => client.query<T>(text, values);
  return {
    client,
    async lockMember(memberId) {
      // Held until COMMIT or ROLLBACK. It also serializes the first payment of a member, when there is no row to lock.
      await query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`payments:member:${memberId}`]);
    },
    async listForMember(memberId) {
      return (await query<PaymentRow>(`SELECT ${COLUMNS} FROM payments WHERE member_id = $1 ORDER BY seq`, [memberId])).rows.map(toPayment);
    },
    async findByRequestId(requestId) {
      const { rows } = await query<PaymentRow>(`SELECT ${COLUMNS} FROM payments WHERE request_id = $1 AND annulment IS NULL`, [requestId]);
      return rows[0] ? toPayment(rows[0]) : undefined;
    },
    nextReceiptNumber: () => receiptCounter.next(client),
    async insert(payment) {
      try {
        await query(
          `INSERT INTO payments (id, receipt_number, member_id, method, payment_date, lines, total, registration, created_by, created_at, request_id, annulment)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, $9, $10, $11, $12::jsonb)`,
          [
            payment.id,
            payment.receiptNumber,
            payment.memberId,
            payment.method,
            payment.paymentDate,
            JSON.stringify(payment.lines),
            payment.total,
            payment.registration ? JSON.stringify(payment.registration) : null,
            payment.createdBy,
            payment.createdAt,
            payment.requestId ?? null,
            payment.annulment ? JSON.stringify(payment.annulment) : null,
          ],
        );
      } catch (error) {
        // Two members sent the same key at once: the first to commit owns it, as a sequential retry would find.
        if ((error as { code?: string; constraint?: string }).code === '23505' && (error as { constraint?: string }).constraint === REQUEST_ID_INDEX) {
          throw new ConflictError('Request id was already used for a different payment');
        }
        throw error;
      }
    },
    async lockForAnnulment(paymentId) {
      // The member's lock comes first, as in a registration, so the two never wait on each other in opposite orders.
      const owner = await query<{ memberId: string }>('SELECT member_id AS "memberId" FROM payments WHERE id = $1', [paymentId]);
      if (!owner.rows[0]) return undefined;
      await this.lockMember(owner.rows[0].memberId);
      const { rows } = await query<PaymentRow>(`SELECT ${COLUMNS} FROM payments WHERE id = $1 FOR UPDATE`, [paymentId]);
      return rows[0] ? toPayment(rows[0]) : undefined;
    },
    async annul(paymentId, annulment) {
      const { rows } = await query<PaymentRow>(`UPDATE payments SET annulment = $2::jsonb WHERE id = $1 RETURNING ${COLUMNS}`, [paymentId, JSON.stringify(annulment)]);
      return toPayment(rows[0]!);
    },
  };
}

/**
 * Payments live in PostgreSQL (migration 103). A registration is one transaction: the member's advisory lock, the
 * checks on the member's payments, the receipt number from the shared counter and the insert commit together.
 */
export function createPgPaymentRepository(pool: pg.Pool): PaymentRepository {
  return {
    async list() {
      const { rows } = await (pool as Queryable).query<PaymentRow>(`SELECT ${COLUMNS} FROM payments ORDER BY seq`);
      return rows.map(toPayment);
    },
    inTransaction: (work) => withTransaction(pool, (client) => work(transactionOn(client))),
  };
}
