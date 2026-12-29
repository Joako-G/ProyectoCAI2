/**
 * The summer camp season and its tariffs (RNF-13: parameters, not code). Dates are `YYYY-MM-DD`, amounts whole pesos.
 * An enrollment gets at most one of the three discounts.
 */
export interface CampSeason {
  startDate: string;
  endDate: string;
  fortnightPrice: number;
  monthPrice: number;
  memberDiscountAmount: number;
  /** Discount of the Colegio de Arquitectos agreement, a whole percentage. */
  agreementDiscountPercent: number;
  cashDiscountAmount: number;
}

/** What the club agreed for the 2026-2027 season, in force until someone saves another configuration. */
export const DEFAULT_CAMP_SEASON: Readonly<CampSeason> = {
  startDate: '2026-12-14',
  endDate: '2027-02-28',
  fortnightPrice: 120_000,
  monthPrice: 220_000,
  memberDiscountAmount: 20_000,
  agreementDiscountPercent: 20,
  cashDiscountAmount: 5_000,
};
