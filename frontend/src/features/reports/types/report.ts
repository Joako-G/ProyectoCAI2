import type { PaymentMethod } from '../../payments/types/payment';

export type ReportGranularity = 'daily' | 'weekly' | 'monthly';

export type IncomeConcept = 'enrollment' | 'socialFee' | 'activityFee' | 'activitySurcharge' | 'classPass' | 'carnetReplacement' | 'trialClass' | 'rental' | 'camp';

/** Mirrors `RevenueReport` in backend/src/modules/reports/report.types.ts. */
export interface RevenueReport {
  granularity: ReportGranularity;
  from: string;
  to: string;
  total: number;
  byConcept: Array<{ concept: IncomeConcept; total: number }>;
  /** Receipt lines per concept. */
  operationsByConcept: Array<{ concept: IncomeConcept; count: number }>;
  byMethod: Array<{ method: PaymentMethod; total: number }>;
  receipts: Array<{
    receiptNumber: number;
    date: string;
    method: PaymentMethod;
    total: number;
    concepts: IncomeConcept[];
    /** Absent when the server could not find the member. */
    member?: { memberNumber: string; fullName: string };
    /** The person paying a receipt that has no member (a trial class, a rental or the camp). */
    payer?: { fullName: string };
  }>;
  annulled: { count: number; total: number };
  /** Receipt numbers issued in the range, annulled ones included. */
  issued: { first: number; last: number; count: number } | null;
}

/** Mirrors `DisciplineSettlement` in backend/src/modules/reports/report.types.ts. */
export interface DisciplineSettlement {
  period: string;
  discipline: { id: string; name: string };
  /** `classes` is present for a member who enrolled by class: how many they paid instead of the month. */
  students: Array<{ memberNumber: string; fullName: string; period: string; classes?: number }>;
  feeTotal: number;
  surchargeTotal: number;
  /** Trial classes of the month, all of it for the teacher. */
  trialClasses: { count: number; total: number };
  /** Classes of members who enrolled by class: what they paid, and the discipline's part of it (the rest is the club's). */
  classPasses: { count: number; total: number; disciplineTotal: number };
}

/** Mirrors `DisciplineIncome` in backend/src/modules/reports/report.types.ts. */
export interface DisciplineIncome {
  from: string;
  to: string;
  /** Every month of the range, oldest first; each discipline's `byMonth` lines up with it. */
  months: string[];
  total: number;
  disciplines: Array<{ id: string; name: string; total: number; fees: number; surcharges: number; classes: number; byMonth: number[] }>;
}
