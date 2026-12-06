import { assertPayments } from '../../modules/payments/payment.shape.js';
import type { StoreImporter } from '../importer.js';
import { readJsonFileIfPresent } from './json-file.js';
import { receiptCounter } from '../receipt-counter.js';

export interface PaymentsImporterFiles {
  payments: string;
}

/**
 * Imports `payments.json` in file order, keeping every id, receipt number, request id and annulment. Idempotent: a
 * payment whose id is already there is skipped. A different payment that reuses a receipt number or a live request id
 * is a real conflict and stops the whole import, so no payment is silently dropped. Then the shared receipt counter is
 * raised to the highest number in the file (it never goes down). Trial classes and rentals share the counter and raise
 * it over their own files in their importers, so after a full import it holds the highest number of the three.
 */
export function createPaymentsImporter(files: PaymentsImporterFiles): StoreImporter {
  return {
    store: 'payments',
    async run({ client }) {
      const parsed = await readJsonFileIfPresent(files.payments);
      const payments = parsed === undefined ? [] : assertPayments(parsed, `file ${files.payments}`);
      let inserted = 0;
      for (const payment of payments) {
        const result = await client.query(
          `INSERT INTO payments (id, receipt_number, member_id, method, payment_date, lines, total, registration, created_by, created_at, request_id, annulment)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, $9, $10, $11, $12::jsonb)
           ON CONFLICT (id) DO NOTHING`,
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
        inserted += result.rowCount ?? 0;
      }

      const highest = payments.reduce((top, payment) => Math.max(top, payment.receiptNumber), 0);
      if (highest > 0) await receiptCounter.ensureAtLeast(client, highest);
      return { read: payments.length, inserted, skipped: payments.length - inserted };
    },
  };
}
