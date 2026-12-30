import { createAgeCategoryService } from '../../src/modules/members/age-category.service.js';
import { createPgAgeCategoryRepository } from '../../src/modules/members/pg-age-category.repository.js';
import { noAudit } from '../audit/helpers.js';
import { resetTables, sharedPool } from '../helpers/postgres.js';
import { fakeDisciplineLookup } from './helpers.js';

export const TODAY = new Date('2026-12-20T15:00:00Z');

/** An empty `member_categories` table in this test file's PostgreSQL schema: the table ships empty in production too. */
export async function createTestContext(now: () => Date = () => TODAY) {
  const pool = await sharedPool();
  await resetTables(pool, 'member_categories');
  const repository = createPgAgeCategoryRepository(pool);
  const service = createAgeCategoryService({ repository, disciplineLookup: fakeDisciplineLookup(), audit: noAudit, now });
  return { service, repository, cleanup: async () => undefined };
}
