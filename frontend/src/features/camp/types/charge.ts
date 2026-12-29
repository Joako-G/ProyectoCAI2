import type { PaymentMethod } from '../../payments/types/payment';
import type { CampModality, CampTurno } from './enrollment';

/** Mirrors backend/src/modules/camp/camp-charge.types.ts. Amounts are whole pesos. */
export type CampDiscount = 'none' | 'member' | 'agreement' | 'cash';

export interface CampCharge {
  id: string;
  receiptNumber: number;
  requestId: string;
  enrollmentId: string;
  childName: string;
  dni: string;
  modality: CampModality;
  turno: CampTurno;
  startsOn: string;
  endsOn: string;
  listPrice: number;
  discount: CampDiscount;
  discountAmount: number;
  amount: number;
  method: PaymentMethod;
  date: string;
  createdBy: string;
  createdAt: string;
  annulment?: { reason: string; by: string; at: string };
}

export interface ChargeCampRequest {
  enrollmentId: string;
  discount: CampDiscount;
  method: PaymentMethod;
  requestId: string;
}
