import { assertMemberships } from '../../modules/memberships/membership.shape.js';
import type { StoreImporter } from '../importer.js';
import { readJsonFileIfPresent } from './json-file.js';

/**
 * Imports `memberships.json` in file order, history included (ended memberships too). Idempotent: a membership whose id
 * is already stored is skipped. A second active membership of the same member in the same discipline breaks the unique
 * index and stops the import, writing nothing (the importers share one transaction).
 */
export function createMembershipsImporter(filePath: string): StoreImporter {
  return {
    store: 'memberships',
    async run({ client }) {
      const parsed = await readJsonFileIfPresent(filePath);
      if (parsed === undefined) return { read: 0, inserted: 0, skipped: 0 };
      const memberships = assertMemberships(parsed, `file ${filePath}`);
      let inserted = 0;
      for (const membership of memberships) {
        try {
          const result = await client.query(
            `INSERT INTO memberships (id, member_id, discipline_id, start_date, status, end_date, end_reason, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (id) DO NOTHING`,
            [
              membership.id, membership.memberId, membership.disciplineId, membership.startDate, membership.status,
              membership.endDate ?? null, membership.endReason ?? null, membership.createdAt, membership.updatedAt,
            ],
          );
          inserted += result.rowCount ?? 0;
        } catch (error) {
          throw new Error(`Could not import membership ${membership.id} (memberships): ${(error as Error).message}`);
        }
      }
      return { read: memberships.length, inserted, skipped: memberships.length - inserted };
    },
  };
}
