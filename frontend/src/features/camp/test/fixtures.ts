import type { CampSeason } from '../types/camp';

export function buildCampSeason(overrides: Partial<CampSeason> = {}): CampSeason {
  return {
    startDate: '2026-12-14',
    endDate: '2027-02-28',
    fortnightPrice: 120000,
    monthPrice: 220000,
    memberDiscountAmount: 20000,
    agreementDiscountPercent: 20,
    cashDiscountAmount: 5000,
    ...overrides,
  };
}
