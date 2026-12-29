import type { PaymentMethod } from '../../payments/types/payment';
import type { CampTurno } from './enrollment';

/** Mirrors backend/src/modules/camp/camp-charge.types.ts. Amounts are whole pesos. */
export const NO_DISCOUNT = 'none';

export interface CampCharge {
  id: string;
  receiptNumber: number;
  requestId: string;
  enrollmentId: string;
  childName: string;
  dni: string;
  modality: string;
  modalityName: string;
  turno: CampTurno;
  startsOn: string;
  endsOn: string;
  listPrice: number;
  /** The id of a discount of the season, or `NO_DISCOUNT`. */
  discount: string;
  /** Absent without a discount. */
  discountName?: string;
  discountAmount: number;
  amount: number;
  method: PaymentMethod;
  date: string;
  createdBy: string;
  createdAt: string;
  annulment?: { reason: string; by: string; at: string };
}

/** A parent the receipt can be sent to; without a link the phone gives no WhatsApp number. */
export interface CampReceiptContact {
  relation: 'mother' | 'father';
  phone: string;
  link: string | null;
}

export interface ChargeCampRequest {
  enrollmentId: string;
  discount: string;
  method: PaymentMethod;
  requestId: string;
}
