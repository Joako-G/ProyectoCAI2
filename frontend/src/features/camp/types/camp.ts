/** Mirrors `CampSeason` in backend/src/modules/camp/camp-season.types.ts. Dates are `YYYY-MM-DD`, amounts whole pesos. */
export interface CampSeason {
  startDate: string;
  endDate: string;
  weekPrice: number;
  fortnightPrice: number;
  monthPrice: number;
  memberDiscountAmount: number;
  agreementDiscountPercent: number;
  cashDiscountAmount: number;
}
