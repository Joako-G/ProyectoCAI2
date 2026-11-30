// Mirrors the backend response shapes (backend/src/modules/trialclasses/trial-class.types.ts).
import type { PaymentMethod } from './payment';

export interface TrialClassAnnulment {
  reason: string;
  /** The user who annulled it. */
  by: string;
  /** ISO instant. */
  at: string;
}

/** One trial class charged to a person who is not necessarily a member, with its numbered receipt. */
export interface TrialClass {
  id: string;
  receiptNumber: number;
  requestId: string;
  /** Digits only. */
  dni: string;
  firstName: string;
  lastName: string;
  disciplineId: string;
  disciplineName: string;
  teacherId: string | null;
  teacherName: string;
  /** Whole pesos, the discipline's trial class price when it was charged. */
  amount: number;
  method: PaymentMethod;
  /** Club-local `YYYY-MM-DD`. */
  date: string;
  createdBy: string;
  createdAt: string;
  annulment?: TrialClassAnnulment;
}

/**
 * Body of `POST /api/payments/trial-classes`. The price, the teacher and the date are decided by the server.
 * `requestId` is one key per prepared charge: a retry with the same key returns the record already created.
 */
export interface ChargeTrialClassRequest {
  dni: string;
  firstName: string;
  lastName: string;
  disciplineId: string;
  method: PaymentMethod;
  requestId: string;
}

/** Optional filters of the history; an empty string means no filter. */
export interface TrialClassFilters {
  dni: string;
  disciplineId: string;
}

/** What opens the charge form already filled: the DNI searched in Cobros and, for a member, the name. */
export interface TrialClassPrefill {
  dni: string;
  firstName: string;
  lastName: string;
}
