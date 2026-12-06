import type { PaymentMethod } from '../payments/payment.types.js';

/** A club space that can be rented: a hall, the buffet, a court. Never deleted; an inactive one cannot be charged. */
export interface RentalSpace {
  id: string;
  name: string;
  active: boolean;
  /** ISO instant. */
  createdAt: string;
}

/** Someone who rents a space. Not a member. */
export interface RentalTenant {
  id: string;
  name: string;
  /** Free text: a phone or an email. */
  contact?: string;
  /** A CUIT or a DNI, digits only. */
  taxId?: string;
  active: boolean;
  createdAt: string;
}

/** What a tenant pays each month for a space. It only suggests the amount of a charge: nothing is owed (rule 4). */
export interface RentalAgreement {
  id: string;
  tenantId: string;
  spaceId: string;
  /** Whole pesos. */
  monthlyAmount: number;
  active: boolean;
  createdAt: string;
}

/** Recorded when a charge is annulled. The record itself is never deleted (RNF-08). */
export interface RentalAnnulment {
  reason: string;
  /** The user who annulled it. */
  by: string;
  /** ISO instant. */
  at: string;
}

/**
 * One rent paid by a tenant for a space and a month, with its numbered receipt. The names are snapshots, so renaming a
 * tenant or a space never alters an old receipt.
 */
export interface RentalCharge {
  id: string;
  /** From the series shared with member payments and trial classes; never reused. */
  receiptNumber: number;
  /** Client-generated idempotency key of the charge. */
  requestId: string;
  tenantId: string;
  tenantName: string;
  spaceId: string;
  spaceName: string;
  /** The agreement the amount came from or was checked against; null when the tenant had none for the space. */
  agreementId: string | null;
  /** The month that was rented, YYYY-MM. */
  period: string;
  /** Whole pesos. */
  amount: number;
  method: PaymentMethod;
  /** Bank reference, only for a transfer. */
  transferReference?: string;
  /** The day the transfer was made (YYYY-MM-DD), only for a transfer. */
  transferDate?: string;
  /** Club-local date the charge was recorded, YYYY-MM-DD. */
  date: string;
  createdBy: string;
  createdAt: string;
  annulment?: RentalAnnulment;
}

/** Everything the module stores: the three catalogs and the charges. */
export interface RentalData {
  spaces: RentalSpace[];
  tenants: RentalTenant[];
  agreements: RentalAgreement[];
  charges: RentalCharge[];
}

/** The three catalogs a repository stores row by row, keyed by what they hold. */
export interface RentalRows {
  space: RentalSpace;
  tenant: RentalTenant;
  agreement: RentalAgreement;
}

export type RentalKind = keyof RentalRows;

export interface SpaceInput {
  name: string;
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

/** A validated charge request. `amount` absent means "the agreement's amount". */
export interface ChargeRentalInput {
  tenantId: string;
  spaceId: string;
  period: string;
  amount?: number;
  method: PaymentMethod;
  transferReference?: string;
  transferDate?: string;
  requestId: string;
}

/** Optional filters of the charge list, combinable. */
export interface RentalChargeQuery {
  tenantId?: string;
  spaceId?: string;
  period?: string;
}

/** The read port other modules (the revenue report) use to see rental charges. */
export interface RentalSource {
  list(): Promise<RentalCharge[]>;
}
