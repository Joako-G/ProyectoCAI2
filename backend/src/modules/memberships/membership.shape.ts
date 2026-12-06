import type { Membership } from './membership.types.js';

const REQUIRED_TEXT_FIELDS = ['id', 'memberId', 'disciplineId', 'startDate', 'createdAt', 'updatedAt'] as const;

function isWellShaped(value: unknown): value is Membership {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (!REQUIRED_TEXT_FIELDS.every((field) => typeof record[field] === 'string')) return false;
  if (record.endReason !== undefined && typeof record.endReason !== 'string') return false;
  if (record.status === 'active') return true;
  return record.status === 'ended' && typeof record.endDate === 'string';
}

/** Checks what was read from `memberships.json` before the importer uses it. `source` names where it came from. */
export function assertMemberships(value: unknown, source: string): Membership[] {
  if (!Array.isArray(value) || !value.every(isWellShaped)) {
    throw new Error(`Invalid memberships ${source}: it must contain a JSON array of memberships`);
  }
  return value;
}
