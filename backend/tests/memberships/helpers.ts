import { createPgMembershipRepository } from '../../src/modules/memberships/pg-membership.repository.js';
import { createMembershipService } from '../../src/modules/memberships/membership.service.js';
import { resetTables, sharedPool } from '../helpers/postgres.js';

export const TODAY = new Date('2026-10-05T15:00:00Z');

export const LUCIA = 'member-lucia';
export const TOMAS = 'member-tomas';
export const BASKET = 'disc-basket';
export const VOLLEY = 'disc-volley';
export const SWIM = 'disc-swim';

/** An empty memberships table in this test file's PostgreSQL schema, as a new temporary file used to be. */
export async function createTestContext(now: () => Date = () => TODAY) {
  const pool = await sharedPool();
  await resetTables(pool, 'memberships');
  const repository = createPgMembershipRepository(pool);
  const service = createMembershipService({ repository, now });
  return { service, repository, cleanup: async () => undefined };
}

export function trackContexts() {
  const cleanups: Array<() => Promise<void>> = [];
  return {
    async create(now?: () => Date) {
      const context = await createTestContext(now);
      cleanups.push(context.cleanup);
      return context;
    },
    async cleanup() {
      while (cleanups.length > 0) await cleanups.pop()!();
    },
  };
}
