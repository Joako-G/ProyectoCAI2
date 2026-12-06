import { assertCashCounts } from '../../modules/cashcount/cashcount.shape.js';
import type { StoreImporter } from '../importer.js';
import { readJsonFileIfPresent } from './json-file.js';

/**
 * Imports `cashcounts.json` in file order, keeping every id, note and frozen snapshot. Idempotent: a close whose id is
 * already there is skipped. A different close for a date that already has one is a real conflict (one close per day)
 * and stops the whole import, so none is silently dropped.
 */
export function createCashCountsImporter(filePath: string): StoreImporter {
  return {
    store: 'cash-counts',
    async run({ client }) {
      const parsed = await readJsonFileIfPresent(filePath);
      if (parsed === undefined) return { read: 0, inserted: 0, skipped: 0 };
      const records = assertCashCounts(parsed, `file ${filePath}`);
      let inserted = 0;
      for (const record of records) {
        const result = await client.query(
          `INSERT INTO cash_counts (id, business_date, expected, counted_cash, variance, variance_note, closed_by, closed_at)
           VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8)
           ON CONFLICT (id) DO NOTHING`,
          [record.id, record.businessDate, JSON.stringify(record.expected), record.countedCash, record.variance, record.varianceNote ?? null, record.closedBy, record.closedAt],
        );
        inserted += result.rowCount ?? 0;
      }
      return { read: records.length, inserted, skipped: records.length - inserted };
    },
  };
}
