import { describe, expect, it } from 'vitest';
import { createPgAuditRepository } from '../../src/modules/audit/pg-audit.repository.js';
import { auditEntry } from '../audit/helpers.js';
import { usePostgres } from '../helpers/postgres.js';

describe('PostgreSQL audit repository', () => {
  const db = usePostgres();
  const repository = () => createPgAuditRepository(db.pool);
  const insertRaw = (action: string, entityType = 'member') =>
    db.pool.query(
      `INSERT INTO audit_entries (id, at, actor_id, actor_name, actor_role, action, entity_type, entity_id)
       VALUES ('raw', '2026-11-01T15:00:00Z', 'user-head', 'Ana', 'head_secretary', $1, $2, 'm1')`,
      [action, entityType],
    );

  it('reads an empty table as an empty log', async () => {
    expect(await repository().list()).toEqual([]);
  });

  it('appends entries in order and keeps the actor snapshot and the changed fields', async () => {
    const second = auditEntry({ id: 'e2', at: '2026-10-01T09:30:00.123Z', action: 'update', changedFields: ['category', 'whatsapp'], actor: { id: 'user-secretary', name: 'Luis Pérez', role: 'secretary' } });
    await repository().append(auditEntry());
    await repository().append(second);
    expect(await createPgAuditRepository(db.pool).list()).toEqual([auditEntry(), second]);
  });

  it('serialises concurrent appends without losing any', async () => {
    await Promise.all(Array.from({ length: 20 }, (_, index) => repository().append(auditEntry({ id: `e${index}` }))));
    expect(await repository().list()).toHaveLength(20);
  });

  it('refuses a second entry with the same id', async () => {
    await repository().append(auditEntry());
    await expect(repository().append(auditEntry({ action: 'update' }))).rejects.toThrow();
    expect(await repository().list()).toEqual([auditEntry()]);
  });

  it('exposes append and list only: there is no way to edit or delete an entry', () => {
    expect(Object.keys(repository()).sort()).toEqual(['append', 'list']);
  });

  it.each([
    ['an unknown action', 'explode', 'member'],
    ['an unknown entity type', 'create', 'spaceship'],
  ])('fails loudly when a stored entry has %s instead of returning a partial log', async (_name, action, entityType) => {
    await insertRaw(action, entityType);
    await expect(repository().list()).rejects.toThrow(/Invalid audit/);
  });
});
