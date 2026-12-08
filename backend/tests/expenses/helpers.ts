import { createExpenseService } from '../../src/modules/expenses/expense.service.js';
import { createPgExpenseRepository } from '../../src/modules/expenses/pg-expense.repository.js';
import type { AuditRecorder } from '../../src/modules/audit/audit.service.js';
import { noAudit } from '../audit/helpers.js';
import { resetTables, sharedPool } from '../helpers/postgres.js';

/** 2026-10-05 in the club time zone. */
export const TODAY = new Date('2026-10-05T15:00:00Z');

export const validBody = { date: '2026-10-05', amount: 12000, category: 'services', description: 'Factura de luz' };

/** The real expense service over an empty expenses table in this test file's PostgreSQL schema, and a fixed clock. */
export async function createTestContext(audit: AuditRecorder = noAudit) {
  const pool = await sharedPool();
  await resetTables(pool, 'expenses');
  const repository = createPgExpenseRepository(pool);
  const service = createExpenseService({ repository, audit, now: () => TODAY });
  return { service, repository, cleanup: async () => undefined };
}
