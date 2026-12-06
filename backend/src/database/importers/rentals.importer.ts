import { assertRentalData } from '../../modules/rentals/rental.shape.js';
import { foldText } from '../../shared/text.js';
import type { StoreImporter } from '../importer.js';
import { receiptCounter } from '../receipt-counter.js';
import { readJsonFileIfPresent } from './json-file.js';

/**
 * Imports `rentals.json` (spaces, tenants, agreements and charges, each in file order), keeping every id, receipt
 * number, request id, optional field and annulment. Idempotent: a row whose id is already there is skipped. A different
 * row that breaks a unique rule (a receipt number, a live request id, a month charged twice, a space name, a second
 * active agreement) is a real conflict and stops the whole import, so none is silently dropped. Then the shared receipt
 * counter is raised to the highest charge number in the file (it never goes down).
 */
export function createRentalsImporter(filePath: string): StoreImporter {
  return {
    store: 'rentals',
    async run({ client }) {
      const parsed = await readJsonFileIfPresent(filePath);
      if (parsed === undefined) return { read: 0, inserted: 0, skipped: 0 };
      const data = assertRentalData(parsed, `file ${filePath}`);
      let inserted = 0;
      const count = (result: { rowCount: number | null }) => {
        inserted += result.rowCount ?? 0;
      };

      for (const space of data.spaces) {
        count(await client.query(
          'INSERT INTO rental_spaces (id, name, name_key, active, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING',
          [space.id, space.name, foldText(space.name), space.active, space.createdAt],
        ));
      }
      for (const tenant of data.tenants) {
        count(await client.query(
          'INSERT INTO rental_tenants (id, name, contact, tax_id, active, created_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING',
          [tenant.id, tenant.name, tenant.contact ?? null, tenant.taxId ?? null, tenant.active, tenant.createdAt],
        ));
      }
      for (const agreement of data.agreements) {
        count(await client.query(
          'INSERT INTO rental_agreements (id, tenant_id, space_id, monthly_amount, active, created_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING',
          [agreement.id, agreement.tenantId, agreement.spaceId, agreement.monthlyAmount, agreement.active, agreement.createdAt],
        ));
      }
      for (const charge of data.charges) {
        count(await client.query(
          `INSERT INTO rental_charges (id, receipt_number, request_id, tenant_id, tenant_name, space_id, space_name, agreement_id, period, amount, method,
             transfer_reference, transfer_date, charge_date, created_by, created_at, annulment)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb)
           ON CONFLICT (id) DO NOTHING`,
          [
            charge.id,
            charge.receiptNumber,
            charge.requestId,
            charge.tenantId,
            charge.tenantName,
            charge.spaceId,
            charge.spaceName,
            charge.agreementId,
            charge.period,
            charge.amount,
            charge.method,
            charge.transferReference ?? null,
            charge.transferDate ?? null,
            charge.date,
            charge.createdBy,
            charge.createdAt,
            charge.annulment ? JSON.stringify(charge.annulment) : null,
          ],
        ));
      }

      const highest = data.charges.reduce((top, charge) => Math.max(top, charge.receiptNumber), 0);
      if (highest > 0) await receiptCounter.ensureAtLeast(client, highest);
      const read = data.spaces.length + data.tenants.length + data.agreements.length + data.charges.length;
      return { read, inserted, skipped: read - inserted };
    },
  };
}
