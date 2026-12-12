import type { DemoUser } from './user.types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWellShaped(value: unknown): value is DemoUser {
  return (
    isRecord(value) &&
    typeof value.id === 'string' && value.id !== '' &&
    ['name', 'email', 'passwordHash', 'role'].every((field) => typeof value[field] === 'string') &&
    typeof value.active === 'boolean' &&
    (value.disciplineIds === undefined || (Array.isArray(value.disciplineIds) && value.disciplineIds.every((id) => typeof id === 'string')))
  );
}

/**
 * Checks what was read from `users.json`: a parsed-but-wrong shape must never reach the database. The messages say what
 * is wrong and where, never a value: the file holds password hashes.
 */
export function assertUsers(value: unknown, source: string): DemoUser[] {
  if (!Array.isArray(value) || !value.every(isWellShaped)) {
    throw new Error(`Invalid users ${source}: it must contain a JSON array of accounts with an id, name, email, password hash, role and active flag`);
  }
  const ids = new Set<string>();
  for (const { id } of value) {
    if (ids.has(id)) throw new Error(`Invalid users ${source}: two accounts share the id ${id}`);
    ids.add(id);
  }
  return value;
}
