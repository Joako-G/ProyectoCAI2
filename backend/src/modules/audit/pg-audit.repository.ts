import type pg from 'pg';
import type { AuditRepository } from './audit.repository.js';
import { assertAuditEntry } from './audit.shape.js';

interface AuditRow {
  id: string;
  at: Date;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  changedFields: string[];
}

const COLUMNS = `id, at, actor_id AS "actorId", actor_name AS "actorName", actor_role AS "actorRole", action,
  entity_type AS "entityType", entity_id AS "entityId", changed_fields AS "changedFields"`;

// A stored entry that fails the checks is refused before anyone reads it, so the screen never shows a partial log.
function toEntry({ at, actorId, actorName, actorRole, ...row }: AuditRow) {
  return assertAuditEntry({ ...row, at: at.toISOString(), actor: { id: actorId, name: actorName, role: actorRole } }, 'in the database');
}

/** The audit log lives in PostgreSQL (migration 204): an append-only table read in the order entries were appended. */
export function createPgAuditRepository(pool: pg.Pool): AuditRepository {
  return {
    async append(entry) {
      await pool.query(
        `INSERT INTO audit_entries (id, at, actor_id, actor_name, actor_role, action, entity_type, entity_id, changed_fields)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [entry.id, entry.at, entry.actor.id, entry.actor.name, entry.actor.role, entry.action, entry.entityType, entry.entityId, entry.changedFields],
      );
    },
    async list() {
      const { rows } = await pool.query<AuditRow>(`SELECT ${COLUMNS} FROM audit_entries ORDER BY seq`);
      return rows.map(toEntry);
    },
  };
}
