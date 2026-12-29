import { CHARGE_LINE_KINDS, type ClubDate } from '../payments/charge.types.js';
import type { PaymentMethod } from '../payments/payment.types.js';
import type { Money, Period } from '../payments/pricing.types.js';

export const REPORT_GRANULARITIES = ['daily', 'weekly', 'monthly'] as const;
export type ReportGranularity = (typeof REPORT_GRANULARITIES)[number];

/**
 * Every concept income can have: the payment lines plus the trial class, the rental and the summer camp, which are
 * separate records and never payment lines. The reports and the Arqueo iterate this list so their concept rows still add up to the total.
 */
export const INCOME_CONCEPTS = [...CHARGE_LINE_KINDS, 'trialClass', 'rental', 'camp'] as const;
export type IncomeConcept = (typeof INCOME_CONCEPTS)[number];

/**
 * One amount of income as reports see it, whatever stored it. Reports read only this shape, so a future
 * source (for example expenses) plugs in through the same kind of port without touching the report DTOs.
 */
export interface IncomeEntry {
  receiptNumber: number;
  /** Club-local date the money was taken. */
  date: ClubDate;
  method: PaymentMethod;
  /** Absent for income that does not come from a member, such as a trial class or a rental. */
  memberId?: string;
  /** Who paid when there is no member to point to; trial classes are charged by name and DNI, rentals to a tenant. */
  payer?: { fullName: string };
  concept: IncomeConcept;
  /** The month the amount is for, which can differ from the month it was paid. */
  period: Period;
  disciplineId?: string;
  amount: Money;
  /** Classes of a new member who enrolled by class: how many, and the part of `amount` that is the discipline's. */
  quantity?: number;
  disciplineAmount?: Money;
  annulled: boolean;
}

export interface IncomeSource {
  list(): Promise<IncomeEntry[]>;
}

export interface StandingSource {
  /** Ids of the members who are up to date ("al día") through that month. */
  upToDate(period: Period): Promise<ReadonlySet<string>>;
}

export interface RevenueQuery {
  granularity: ReportGranularity;
  /** Any club-local date inside the day, week (Monday to Sunday) or month to report. */
  date: ClubDate;
}

export interface RevenueReport {
  granularity: ReportGranularity;
  from: ClubDate;
  to: ClubDate;
  /** Valid (not annulled) income; the concept, method and receipt figures below each add up to it. */
  total: Money;
  byConcept: Array<{ concept: IncomeConcept; total: Money }>;
  /** Receipt lines per concept, for the printed report. Kept apart from `byConcept`, which the Arqueo stores as a snapshot. */
  operationsByConcept: Array<{ concept: IncomeConcept; count: number }>;
  byMethod: Array<{ method: PaymentMethod; total: Money }>;
  receipts: Array<{
    receiptNumber: number;
    date: ClubDate;
    method: PaymentMethod;
    total: Money;
    /** The concepts the receipt charged, in the order the reports list them. */
    concepts: IncomeConcept[];
    /** Absent when the member no longer exists in the list; never guessed. */
    member?: { memberNumber: string; fullName: string };
    /** The person paying, for a receipt that has no member (a trial class). */
    payer?: { fullName: string };
  }>;
  /** Annulled payments of the range, shown apart and never netted into the figures above. */
  annulled: { count: number; total: Money };
  /** Receipt numbers handed out in the range, annulled ones included; `null` when none were. */
  issued: { first: number; last: number; count: number } | null;
}

export interface DisciplineSettlementQuery {
  period: Period;
  disciplineId: string;
}

export interface DisciplineSettlement {
  period: Period;
  discipline: { id: string; name: string };
  /**
   * Up-to-date members who paid this discipline's fee for the month, or enrolled by class in it. Name, member number
   * and month only: the club decided the list never shows the DNI. `classes` is how many classes were paid, present
   * only for a member who enrolled by class, so the teacher can tell them from one who paid the month.
   */
  students: Array<{ memberNumber: string; fullName: string; period: Period; classes?: number }>;
  /** Every fee collected for the discipline and month, including from members who are not listed. */
  feeTotal: Money;
  /** Late-payment surcharges linked to the discipline, kept out of `feeTotal`. */
  surchargeTotal: Money;
  /**
   * Trial classes of the discipline dated in the month, annulled ones excluded. All of it goes to the teacher.
   * One line per discipline, so classes of different lead teachers in the same month are added together.
   */
  trialClasses: { count: number; total: Money };
  /**
   * Classes paid by members who enrolled by class, kept out of `feeTotal`. `total` is what they paid and
   * `disciplineTotal` the discipline's part of it, as it was split on the day of each charge; the rest is the club's.
   */
  classPasses: { count: number; total: Money; disciplineTotal: Money };
}

export interface DisciplineIncomeQuery {
  /** First month of the range, `YYYY-MM`. */
  from: Period;
  /** Last month of the range, `YYYY-MM`, included. */
  to: Period;
}

/** What each discipline took in over a range of months, counted by the day the money was taken. */
export interface DisciplineIncome {
  from: Period;
  to: Period;
  /** Every month of the range, oldest first; each discipline's `byMonth` lines up with it. */
  months: Period[];
  /** Valid activity fees, their surcharges and the discipline's part of the classes; the disciplines' totals add up to it. */
  total: Money;
  /** Biggest first; a discipline that took nothing in the range is not listed. */
  disciplines: Array<{ id: string; name: string; total: Money; fees: Money; surcharges: Money; classes: Money; byMonth: Money[] }>;
}
