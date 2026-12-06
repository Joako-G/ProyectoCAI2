import { createCashCountService } from '../../src/modules/cashcount/cashcount.service.js';
import { createPgCashCountRepository } from '../../src/modules/cashcount/pg-cashcount.repository.js';
import { createReportService } from '../../src/modules/reports/report.service.js';
import type { IncomeEntry } from '../../src/modules/reports/report.types.js';
import { noAudit } from '../audit/helpers.js';
import { usePostgres } from '../helpers/postgres.js';

// The cash counts live in PostgreSQL: importing this module gives the test file its own schema (emptied before each test).
const db = usePostgres();

/** 2026-10-05 in the club time zone. */
export const TODAY = new Date('2026-10-05T15:00:00Z');

export function incomeEntry(overrides: Partial<IncomeEntry> = {}): IncomeEntry {
  return {
    receiptNumber: 1,
    date: '2026-10-05',
    method: 'cash',
    memberId: 'm1',
    concept: 'socialFee',
    period: '2026-10',
    amount: 1000,
    annulled: false,
    ...overrides,
  };
}

export const MEMBERS = [{ id: 'm1', memberNumber: '0001', firstName: 'Lucía', lastName: 'Pérez' }];
export const DISCIPLINES = [{ id: 'basket', name: 'Básquet' }];

/** Real report and cash count services over fixed income entries and PostgreSQL cash counts. */
export async function createTestContext(entries: IncomeEntry[] = [incomeEntry()]) {
  const repository = createPgCashCountRepository(db.pool);
  const reports = createReportService({
    income: { list: async () => entries },
    standing: { upToDate: async () => new Set(MEMBERS.map((member) => member.id)) },
    members: { list: async () => MEMBERS },
    disciplines: { findByIds: async (ids) => DISCIPLINES.filter((discipline) => ids.includes(discipline.id)) },
  });
  const cashCount = createCashCountService({ audit: noAudit, repository, revenue: reports, now: () => TODAY });
  return { reports, cashCount, repository, cleanup: async () => undefined };
}
