import { assertAuditEntries } from '../../modules/audit/audit.shape.js';
import type { StoreImporter } from '../importer.js';
import { readJsonFileIfPresent } from './json-file.js';

/**
 * Imports `audit.json` in file order, keeping ids, instants, actor snapshots and changed fields. Idempotent: an entry
 * whose id is already stored is skipped. The file is never changed or deleted.
 */
export function createAuditImporter(filePath: string): StoreImporter {
  return {
    store: 'audit',
    async run({ client }) {
      const parsed = await readJsonFileIfPresent(filePath);
      if (parsed === undefined) return { read: 0, inserted: 0, skipped: 0 };
      const entries = assertAuditEntries(parsed, `file ${filePath}`);
      let inserted = 0;
      for (const entry of entries) {
        const result = await client.query(
          `INSERT INTO audit_entries (id, at, actor_id, actor_name, actor_role, action, entity_type, entity_id, changed_fields)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (id) DO NOTHING`,
          [entry.id, entry.at, entry.actor.id, entry.actor.name, entry.actor.role, entry.action, entry.entityType, entry.entityId, entry.changedFields],
        );
        inserted += result.rowCount ?? 0;
      }
      return { read: entries.length, inserted, skipped: entries.length - inserted };
    },
  };
}
