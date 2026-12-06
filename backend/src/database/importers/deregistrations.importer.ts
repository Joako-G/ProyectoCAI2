import { assertDeregistrationRecords } from '../../modules/payments/deregistration.shape.js';
import type { StoreImporter } from '../importer.js';
import { readJsonFileIfPresent } from './json-file.js';

/**
 * Imports `deregistrations.json`, closed and open records, in file order. Idempotent: a record is skipped when its
 * member already has one with the same deregistration date (that pair identifies it: a new one needs a later date),
 * or when it would be a second open record for a member.
 */
export function createDeregistrationsImporter(filePath: string): StoreImporter {
  return {
    store: 'deregistrations',
    async run({ client }) {
      const parsed = await readJsonFileIfPresent(filePath);
      if (parsed === undefined) return { read: 0, inserted: 0, skipped: 0 };
      const records = assertDeregistrationRecords(parsed, `file ${filePath}`);
      let inserted = 0;
      for (const record of records) {
        const result = await client.query(
          `INSERT INTO deregistrations (member_id, deregistered_on, frozen_through, recorded_at, closed_on)
           SELECT $1::text, $2::date, $3::text, $4::timestamptz, $5::date
            WHERE NOT EXISTS (SELECT 1 FROM deregistrations WHERE member_id = $1::text AND deregistered_on = $2::date)
           ON CONFLICT (member_id) WHERE closed_on IS NULL DO NOTHING`,
          [record.memberId, record.deregisteredOn, record.frozenThrough, record.recordedAt, record.closedOn ?? null],
        );
        inserted += result.rowCount ?? 0;
      }
      return { read: records.length, inserted, skipped: records.length - inserted };
    },
  };
}
