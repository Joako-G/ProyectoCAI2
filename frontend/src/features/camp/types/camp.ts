// Mirrors backend/src/modules/camp/camp-season.types.ts. Dates are `YYYY-MM-DD`, amounts whole pesos.

/** `days`: calendar days. `month`: until the end of the calendar month. `daily`: each day from Monday to Friday. */
export type CampRateUnit = 'days' | 'month' | 'daily';

/** One price of the camp; its id is the `modality` of the enrollments that take it. */
export interface CampRate {
  id: string;
  name: string;
  price: number;
  unit: CampRateUnit;
  /** Only for `days`. */
  days?: number;
}

export type CampDiscountKind = 'amount' | 'percent';
export type CampDiscountCondition = 'none' | 'member' | 'cash';

export interface CampDiscountRule {
  id: string;
  name: string;
  kind: CampDiscountKind;
  /** Whole pesos, or a whole percentage. */
  value: number;
  condition: CampDiscountCondition;
}

export interface CampSeason {
  startDate: string;
  endDate: string;
  rates: CampRate[];
  discounts: CampDiscountRule[];
}
