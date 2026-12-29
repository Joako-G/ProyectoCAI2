import { createPgCampSeasonRepository } from '../../src/modules/camp/pg-camp-season.repository.js';
import { createCampSeasonService } from '../../src/modules/camp/camp-season.service.js';
import type { CampSeason } from '../../src/modules/camp/camp-season.types.js';
import type { AuditRecorder } from '../../src/modules/audit/audit.service.js';
import type { AuditRecordInput } from '../../src/modules/audit/audit.types.js';
import { usePostgres } from '../helpers/postgres.js';

// Importing this module gives the test file its own PostgreSQL schema (emptied before each test).
const db = usePostgres();

export const SEASON: CampSeason = {
  startDate: '2026-12-21',
  endDate: '2027-02-26',
  weekPrice: 75_000,
  fortnightPrice: 130_000,
  monthPrice: 240_000,
  memberDiscountAmount: 25_000,
  agreementDiscountPercent: 15,
  cashDiscountAmount: 6_000,
};

export function createTestContext() {
  const recorded: AuditRecordInput[] = [];
  const audit: AuditRecorder = { record: async (input) => { recorded.push(input); } };
  const service = createCampSeasonService({ repository: createPgCampSeasonRepository(db.pool), audit });
  return { service, recorded };
}
