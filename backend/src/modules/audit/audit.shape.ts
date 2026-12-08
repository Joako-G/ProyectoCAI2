import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, type AuditEntry } from './audit.types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWellShaped(value: unknown): value is AuditEntry {
  if (!isRecord(value)) return false;
  if (!['id', 'at', 'entityId'].every((field) => typeof value[field] === 'string')) return false;
  // The filters compare instants, so an unreadable one would silently misplace an entry.
  if (Number.isNaN(Date.parse(value.at as string))) return false;
  if (!(AUDIT_ACTIONS as readonly unknown[]).includes(value.action)) return false;
  if (!(AUDIT_ENTITY_TYPES as readonly unknown[]).includes(value.entityType)) return false;
  if (!Array.isArray(value.changedFields) || !value.changedFields.every((field) => typeof field === 'string')) return false;
  const { actor } = value;
  return isRecord(actor) && ['id', 'name', 'role'].every((field) => typeof actor[field] === 'string');
}

/** Checks one entry read from the database before anyone uses it. `source` names where it came from, for the message. */
export function assertAuditEntry(value: unknown, source: string): AuditEntry {
  if (!isWellShaped(value)) throw new Error(`Invalid audit log ${source}: a stored entry has the wrong shape`);
  return value;
}

/** Checks what was read from `audit.json` (the importer): a parsed-but-wrong shape must never reach the database. */
export function assertAuditEntries(value: unknown, source: string): AuditEntry[] {
  if (!Array.isArray(value) || !value.every(isWellShaped)) {
    throw new Error(`Invalid audit log ${source}: it must contain a JSON array of audit entries`);
  }
  return value;
}
