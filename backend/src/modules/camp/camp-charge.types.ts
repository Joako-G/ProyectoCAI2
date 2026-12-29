import type { PaymentMethod } from '../payments/payment.types.js';
import type { CampTurno } from './camp-enrollment.types.js';

/** The `discount` of a charge without one. Any other value is the id of a discount of the season; they never stack. */
export const NO_DISCOUNT = 'none';

/** Recorded when a charge is annulled. The record itself is never deleted (RNF-08). */
export interface CampChargeAnnulment {
  reason: string;
  /** The user who annulled it. */
  by: string;
  /** ISO instant. */
  at: string;
}

/**
 * The single payment of an enrollment, with its numbered receipt. The child, the period and the prices are snapshots, so
 * later changes to the enrollment or the tariffs never alter an old receipt. Amounts are whole pesos.
 */
export interface CampCharge {
  id: string;
  /** From the series shared with member payments; never reused. */
  receiptNumber: number;
  /** Client-generated idempotency key of the charge. */
  requestId: string;
  enrollmentId: string;
  /** First and last name. */
  childName: string;
  dni: string;
  modality: string;
  modalityName: string;
  turno: CampTurno;
  startsOn: string;
  endsOn: string;
  /** The season's price of the modality when it was charged; for a price per day, of all its days. */
  listPrice: number;
  discount: string;
  /** Absent without a discount. */
  discountName?: string;
  discountAmount: number;
  /** `listPrice` less `discountAmount`; at least one peso. */
  amount: number;
  method: PaymentMethod;
  /** Club-local date, YYYY-MM-DD. */
  date: string;
  createdBy: string;
  /** ISO instant. */
  createdAt: string;
  annulment?: CampChargeAnnulment;
}

/** A validated charge request. */
export interface ChargeCampInput {
  enrollmentId: string;
  discount: string;
  method: PaymentMethod;
  requestId: string;
}

/** Optional filters of the list, combinable. `from` and `to` select by charge date. */
export interface CampChargeQuery {
  enrollmentId?: string;
  dni?: string;
  from?: string;
  to?: string;
}

/** The read port other modules (the revenue report) use to see camp charges. */
export interface CampChargeSource {
  list(): Promise<CampCharge[]>;
}
