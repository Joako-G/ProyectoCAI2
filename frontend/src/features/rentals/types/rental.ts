// Mirrors the backend response shapes (backend/src/modules/rentals/rental.types.ts).
import type { PaymentMethod } from '../../payments/types/payment';

/** A club space that can be rented. Never deleted: an inactive one cannot be charged. */
export interface RentalSpace {
  id: string;
  name: string;
  active: boolean;
  createdAt: string;
}

/** Someone who rents a space; not a member. */
export interface RentalTenant {
  id: string;
  name: string;
  contact?: string;
  /** A CUIT or a DNI, digits only. */
  taxId?: string;
  active: boolean;
  createdAt: string;
}

/** What a tenant pays each month for a space; it only suggests the amount of a charge. */
export interface RentalAgreement {
  id: string;
  tenantId: string;
  spaceId: string;
  /** Whole pesos. */
  monthlyAmount: number;
  active: boolean;
  createdAt: string;
}

export interface RentalAnnulment {
  reason: string;
  /** The user who annulled it. */
  by: string;
  /** ISO instant. */
  at: string;
}

/** One rent paid by a tenant for a space and a month, with its numbered receipt. */
export interface RentalCharge {
  id: string;
  receiptNumber: number;
  requestId: string;
  tenantId: string;
  tenantName: string;
  spaceId: string;
  spaceName: string;
  agreementId: string | null;
  /** The rented month, `YYYY-MM`. */
  period: string;
  /** Whole pesos. */
  amount: number;
  method: PaymentMethod;
  transferReference?: string;
  /** `YYYY-MM-DD`. */
  transferDate?: string;
  /** Club-local `YYYY-MM-DD` the charge was recorded. */
  date: string;
  createdBy: string;
  createdAt: string;
  annulment?: RentalAnnulment;
}

export interface TenantInput {
  name: string;
  contact?: string;
  taxId?: string;
}

export interface AgreementInput {
  tenantId: string;
  spaceId: string;
  monthlyAmount: number;
}

/**
 * Body of `POST /api/rentals/charges`. `requestId` is one key per prepared charge: a retry with the same
 * key returns the record already created. An omitted `amount` means the active agreement's.
 */
export interface ChargeRentalRequest {
  tenantId: string;
  spaceId: string;
  period: string;
  amount?: number;
  method: PaymentMethod;
  transferReference?: string;
  transferDate?: string;
  requestId: string;
}

/** Optional filters of the charge history; an empty string means no filter. */
export interface RentalChargeFilters {
  tenantId: string;
  spaceId: string;
  /** `YYYY-MM`. */
  period: string;
}
