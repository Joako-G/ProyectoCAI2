import type { Queryable } from './transaction.js';

export interface CollectionChanges<T> {
  /** Rows that are new or differ from what was read, in the order the change returned them. */
  upserts: T[];
  /** Ids that were read and are no longer in the result. */
  removedIds: string[];
}

/**
 * What a whole-collection `mutate(change)` must write back: only the rows that are new or changed, and the ids that
 * disappeared. A row that came back equal is not written, so editing one member never rewrites the others.
 */
export function collectionChanges<T extends { id: string }>(before: readonly T[], after: readonly T[]): CollectionChanges<T> {
  const stored = new Map(before.map((row) => [row.id, stableJson(row)]));
  const keptIds = new Set(after.map((row) => row.id));
  return {
    upserts: after.filter((row) => stored.get(row.id) !== stableJson(row)),
    removedIds: before.filter((row) => !keptIds.has(row.id)).map((row) => row.id),
  };
}

// Key order must not make an equal row look changed (a spread can reorder keys).
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, nested: unknown) =>
    nested !== null && typeof nested === 'object' && !Array.isArray(nested)
      ? Object.fromEntries(Object.entries(nested as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)))
      : nested,
  );
}

/**
 * Serializes every `mutate` of one table: the lock is held until the transaction ends, so two changes never read the
 * same rows and write over each other. Reads do not take it.
 */
export async function lockTable(client: Queryable, table: string): Promise<void> {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`table:${table}`]);
}
