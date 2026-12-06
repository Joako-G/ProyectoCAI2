import { assertPayments } from '../../modules/payments/payment.shape.js';
import type { StoreImporter } from '../importer.js';
import { readJsonFileIfPresent } from './json-file.js';
import { receiptCounter } from '../receipt-counter.js';

export interface PaymentsImporterFiles {
  payments: string;
  /** Read only for its receipt numbers, until trial classes have their own importer (T5). */
  trialClasses: string;
  /** Read only for its charges' receipt numbers, until rentals have their own importer (T6). */
  rentals: string;
}

// Payments, trial classes and rentals share one receipt series, so the counter must continue after the highest number
// any of the three files already holds. Anything that is not a receipt number is ignored: those files are checked by
// their own importers.
function highestReceiptNumber(records: unknown): number {
  if (!Array.isArray(records)) return 0;
  return records.reduce<number>((highest, record) => {
    const number = (record as { receiptNumber?: unknown } | null)?.receiptNumber;
    return Number.isSafeInteger(number) && (number as number) > highest ? (number as number) : highest;
  }, 0);
}

/**
 * Imports `payments.json` in file order, keeping every id, receipt number, request id and annulment. Idempotent: a
 * payment whose id is already there is skipped. A different payment that reuses a receipt number or a live request id
 * is a real conflict and stops the whole import, so no payment is silently dropped. Then the shared receipt counter is
 * raised to the highest number over payments, trial classes and rentals (it never goes down).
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

      const [trialClasses, rentals] = await Promise.all([readJsonFileIfPresent(files.trialClasses), readJsonFileIfPresent(files.rentals)]);
      const rentalCharges = (rentals as { charges?: unknown } | undefined)?.charges;
      const highest = Math.max(highestReceiptNumber(payments), highestReceiptNumber(trialClasses), highestReceiptNumber(rentalCharges));
      if (highest > 0) await receiptCounter.ensureAtLeast(client, highest);
      return { read: payments.length, inserted, skipped: payments.length - inserted };
    },
  };
}
