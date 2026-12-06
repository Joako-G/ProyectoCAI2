import { assertTrialClasses } from '../../modules/trialclasses/trial-class.shape.js';
import type { StoreImporter } from '../importer.js';
import { receiptCounter } from '../receipt-counter.js';
import { readJsonFileIfPresent } from './json-file.js';

/**
 * Imports `trial-classes.json` in file order, keeping every id, receipt number, request id and annulment. Idempotent: a
 * trial class whose id is already there is skipped. A different one that reuses a receipt number or a live request id
 * is a real conflict and stops the whole import, so none is silently dropped. Then the shared receipt counter is raised
 * to the highest number in the file (it never goes down).
 */
export function createTrialClassesImporter(filePath: string): StoreImporter {
  return {
    store: 'trial-classes',
    async run({ client }) {
      const parsed = await readJsonFileIfPresent(filePath);
      if (parsed === undefined) return { read: 0, inserted: 0, skipped: 0 };
      const records = assertTrialClasses(parsed, `file ${filePath}`);
      let inserted = 0;
      for (const record of records) {
        const result = await client.query(
          `INSERT INTO trial_classes (id, receipt_number, request_id, dni, first_name, last_name, discipline_id, discipline_name, teacher_id, teacher_name,
             amount, method, trial_date, created_by, created_at, annulment)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb)
           ON CONFLICT (id) DO NOTHING`,
          [
            record.id,
            record.receiptNumber,
            record.requestId,
            record.dni,
            record.firstName,
            record.lastName,
            record.disciplineId,
            record.disciplineName,
            record.teacherId,
            record.teacherName,
            record.amount,
            record.method,
            record.date,
            record.createdBy,
            record.createdAt,
            record.annulment ? JSON.stringify(record.annulment) : null,
          ],
        );
        inserted += result.rowCount ?? 0;
      }
      const highest = records.reduce((top, record) => Math.max(top, record.receiptNumber), 0);
      if (highest > 0) await receiptCounter.ensureAtLeast(client, highest);
      return { read: records.length, inserted, skipped: records.length - inserted };
    },
  };
}
