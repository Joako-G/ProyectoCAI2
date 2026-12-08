import type pg from 'pg';
import { createAuditService, type AuditActorDirectory, type AuditRecorder } from '../../src/modules/audit/audit.service.js';
import type { AuditLabelSources } from '../../src/modules/audit/audit.labels.js';
import type { AuditEntry } from '../../src/modules/audit/audit.types.js';
import { createPgAuditRepository } from '../../src/modules/audit/pg-audit.repository.js';
import { resetTables, sharedPool } from '../helpers/postgres.js';

/** A recorder for tests that do not care about the audit log. */
export const noAudit: AuditRecorder = { record: async () => undefined };

export const HEAD_ACTOR = { id: 'user-head', name: 'Ana Gómez', role: 'head_secretary' };
export const SECRETARY_ACTOR = { id: 'user-secretary', name: 'Luis Pérez', role: 'secretary' };

/** Resolves the two synthetic actors above; anyone else is unknown. */
export const actors: AuditActorDirectory = {
  find: (id) => [HEAD_ACTOR, SECRETARY_ACTOR].find((actor) => actor.id === id),
};

/** One stored entry, as the repository and the importer see it. */
export function auditEntry(overrides: Partial<AuditEntry> = {}): AuditEntry {
  return {
    id: 'e1',
    at: '2026-11-01T15:00:00.000Z',
    actor: { ...HEAD_ACTOR },
    action: 'create',
    entityType: 'member',
    entityId: 'm1',
    changedFields: [],
    ...overrides,
  };
}

/** Everything the audit table holds, every column of every row, as text: what a check for leaked data reads. */
export async function storedAuditText(pool: pg.Pool): Promise<string> {
  const { rows } = await pool.query<{ text: string | null }>(`SELECT json_agg(row_to_json(a) ORDER BY seq)::text AS text FROM audit_entries a`);
  return rows[0]?.text ?? '[]';
}

/** The real audit service over an empty audit table in this test file's PostgreSQL schema, with a fixed clock and predictable ids. */
export async function createTestContext(options: { now?: () => Date; labels?: AuditLabelSources } = {}) {
  const pool = await sharedPool();
  await resetTables(pool, 'audit_entries');
  const repository = createPgAuditRepository(pool);
  let sequence = 0;
  const service = createAuditService({
    repository,
    actors,
    labels: options.labels,
    now: options.now ?? (() => new Date('2026-11-01T15:00:00Z')),
    newId: () => `entry-${++sequence}`,
  });
  return {
    service,
    repository,
    storedText: () => storedAuditText(pool),
    /** Stores an entry no reader accepts, as a corrupt audit file used to be. */
    corrupt: async () => {
      await pool.query(
        `INSERT INTO audit_entries (id, at, actor_id, actor_name, actor_role, action, entity_type, entity_id)
         VALUES ('corrupt', now(), 'user-head', 'Ana', 'head_secretary', 'explode', 'member', 'm1')`,
      );
    },
    cleanup: async () => undefined,
  };
}
