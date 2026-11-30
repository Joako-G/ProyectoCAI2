import type { PaymentMethod } from '../payments/payment.types.js';

/** Recorded when a trial class is annulled. The record itself is never deleted (RNF-08). */
export interface TrialClassAnnulment {
  reason: string;
  /** The user who annulled it. */
  by: string;
  /** ISO instant. */
  at: string;
}

/**
 * One trial class charged to a person who is not necessarily a member, with its numbered receipt. The price, the
 * lead teacher and the discipline name are snapshots, so later changes to the discipline never alter an old receipt.
 */
export interface TrialClass {
  id: string;
  /** From the series shared with member payments; never reused. */
  receiptNumber: number;
  /** Client-generated idempotency key of the charge. */
  requestId: string;
  /** Normalized: digits only. */
  dni: string;
  firstName: string;
  lastName: string;
  disciplineId: string;
  disciplineName: string;
  /** The discipline's lead teacher when it was charged; null for a discipline whose teachers were typed in as names. */
  teacherId: string | null;
  teacherName: string;
  /** Whole pesos, the discipline's trial class price when it was charged. All of it goes to the teacher. */
  amount: number;
  method: PaymentMethod;
  /** Club-local date, YYYY-MM-DD. */
  date: string;
  createdBy: string;
  /** ISO instant. */
  createdAt: string;
  annulment?: TrialClassAnnulment;
}

/** A validated charge request. */
export interface ChargeTrialClassInput {
  dni: string;
  firstName: string;
  lastName: string;
  disciplineId: string;
  method: PaymentMethod;
  requestId: string;
}

/** Optional filters of the list, combinable. `dni` is matched after normalizing it. */
export interface TrialClassQuery {
  dni?: string;
  disciplineId?: string;
}

/** What the module reads from a discipline; the staffed discipline view satisfies it. */
export interface TrialClassDiscipline {
  id: string;
  name: string;
  status: 'active' | 'inactive';
  /** Absent: the discipline has no trial class price, so none can be charged. */
  trialClassPrice?: number;
  trialClassLimit: number;
  leadTeacherId: string | null;
  leadTeacher: string;
}

/** The read port other modules (the revenue report) use to see trial classes. */
export interface TrialClassSource {
  list(): Promise<TrialClass[]>;
}
