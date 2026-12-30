import type { FeeCoverage, ScholarshipRow, ScholarshipType } from '../types/scholarship';

const ALL = { kind: 'percent', value: 100 } as const;
const NOTHING = { kind: 'percent', value: 0 } as const;

export const TOTAL_COVERAGE: FeeCoverage = { enrollment: ALL, socialFee: ALL, activityFee: ALL, carnetReplacement: ALL };
export const HALF_COVERAGE: FeeCoverage = { enrollment: NOTHING, socialFee: NOTHING, activityFee: ALL, carnetReplacement: NOTHING };

export function buildScholarshipType(overrides: Partial<ScholarshipType> = {}): ScholarshipType {
  return { id: 'total', name: 'Beca total', coverage: TOTAL_COVERAGE, durationMonths: 12, surcharge: true, status: 'active', createdAt: '2026-12-30T12:00:00.000Z', ...overrides };
}

/** A total scholarship of Lucía Ríos from October 2026 through September 2027. */
export function buildScholarship(overrides: Partial<ScholarshipRow> = {}): ScholarshipRow {
  return {
    id: 'grant-1',
    memberId: 'member-1',
    typeId: 'total',
    name: 'Beca total',
    coverage: TOTAL_COVERAGE,
    surcharge: true,
    from: '2026-10',
    through: '2027-09',
    memberNumber: '0007',
    memberName: 'Lucía Ríos',
    ...overrides,
  };
}
