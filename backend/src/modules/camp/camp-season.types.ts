/**
 * How long a price covers. `days`: a number of calendar days, weekends included. `month`: until the end of the calendar
 * month it starts in. `daily`: the secretary picks the last day, and each day from Monday to Friday is charged.
 */
export const CAMP_RATE_UNITS = ['days', 'month', 'daily'] as const;
export type CampRateUnit = (typeof CAMP_RATE_UNITS)[number];

/** One price of the camp. Its id is the `modality` of the enrollments that take it. */
export interface CampRate {
  id: string;
  name: string;
  /** Whole pesos: of the whole modality, or of each day when the unit is `daily`. */
  price: number;
  unit: CampRateUnit;
  /** Only for `days`. */
  days?: number;
}

export const CAMP_DISCOUNT_KINDS = ['amount', 'percent'] as const;
/** Who may take a discount: anyone, a child linked to an active member, or whoever pays in cash. */
export const CAMP_DISCOUNT_CONDITIONS = ['none', 'member', 'cash'] as const;

export interface CampDiscountRule {
  id: string;
  name: string;
  kind: (typeof CAMP_DISCOUNT_KINDS)[number];
  /** Whole pesos, or a whole percentage. */
  value: number;
  condition: (typeof CAMP_DISCOUNT_CONDITIONS)[number];
}

/**
 * The summer camp season and its tariffs (RNF-13: parameters, not code). Dates are `YYYY-MM-DD`. An enrollment gets at
 * most one discount.
 */
export interface CampSeason {
  startDate: string;
  endDate: string;
  rates: CampRate[];
  discounts: CampDiscountRule[];
}

/** What the club agreed for the 2026-2027 season, in force until someone saves another configuration. */
export const DEFAULT_CAMP_SEASON: Readonly<CampSeason> = {
  startDate: '2026-12-14',
  endDate: '2027-02-28',
  rates: [
    { id: 'week', name: 'Semana', price: 70_000, unit: 'days', days: 7 },
    { id: 'fortnight', name: 'Quincena', price: 120_000, unit: 'days', days: 15 },
    { id: 'month', name: 'Mes completo', price: 220_000, unit: 'month' },
  ],
  discounts: [
    { id: 'member', name: 'Socio', kind: 'amount', value: 20_000, condition: 'member' },
    { id: 'agreement', name: 'Convenio Colegio de Arquitectos', kind: 'percent', value: 20, condition: 'none' },
    { id: 'cash', name: 'Pago en efectivo', kind: 'amount', value: 5_000, condition: 'cash' },
  ],
};
