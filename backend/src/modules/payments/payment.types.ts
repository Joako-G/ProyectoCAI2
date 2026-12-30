import type { Charge, ChargeConcept, ChargeLine, ClubDate, FirstTimeRegistration } from './charge.types.js';
import type { PastDeactivation } from './deregistration.types.js';
import type { Money, Period } from './pricing.types.js';

export const PAYMENT_METHODS = ['cash', 'debit', 'qr', 'transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Recorded on the payment when it is annulled. The payment itself is never deleted (RNF-08). */
export interface PaymentAnnulment {
  reason: string;
  annulledBy: string;
  /** ISO instant. */
  annulledAt: string;
}

/**
 * One receipt. `lines` and `total` are a snapshot of what was charged, so later tariff or rule
 * changes never alter it. An annulled payment keeps its receipt number but no longer settles anything.
 */
export interface Payment {
  id: string;
  /** Correlative integer, allocated in the same repository write as the payment, never reused. */
  receiptNumber: number;
  memberId: string;
  method: PaymentMethod;
  /** Club-local date the payment was taken; drives the surcharge tier. */
  paymentDate: ClubDate;
  lines: ChargeLine[];
  total: number;
  registration?: FirstTimeRegistration;
  createdBy: string;
  /** ISO instant. */
  createdAt: string;
  /** Client-generated idempotency key of the registration; absent on payments stored before it existed. */
  requestId?: string;
  annulment?: PaymentAnnulment;
}

/** A month with at least one unpaid concept. Only social and activity fees are derived as owed. */
export interface OwedPeriod {
  period: Period;
  concepts: Array<Extract<ChargeConcept, { kind: 'socialFee' | 'activityFee' }>>;
}

/**
 * What a new member would pay today. `classPrice` is present while the club offers to enroll by class: what one class
 * costs, so the screen knows when to show the option.
 */
export interface EnrollmentPreview extends Charge {
  classPrice?: Money;
}

/** The classes of one discipline a new member pays instead of the month. */
export interface ClassSelection {
  disciplineId: string;
  quantity: number;
}

export type AccountStanding = 'up_to_date' | 'debtor' | 'deregistered';

export interface MemberAccount {
  memberId: string;
  /** Club-local date the account was derived for. */
  asOf: ClubDate;
  standing: AccountStanding;
  /** Every owed month, due or not. The standing counts only `dueMonthCount`. */
  unpaidPeriodCount: number;
  /** Owed months already due: the ones that count toward the standing. */
  dueMonthCount: number;
  /** The owed month not yet due (at most the current one) and the day it falls due; null when there is none. */
  upcoming: { period: Period; dueDate: ClubDate } | null;
  owed: OwedPeriod[];
  /** Whether the enrollment fee can be charged: a new member, or a deregistered one with the old debt paid; false once it was paid. */
  enrollmentAvailable: boolean;
  /** The current month's fees, offered with the enrollment to a deregistered member whose old debt is all paid. */
  reregistration?: OwedPeriod;
  /** The times a secretary deactivated the member, newest first, with the debt each one ended. Absent when never. */
  deactivations?: PastDeactivation[];
  /**
   * The marks of months without activity, every month's: those disciplines owe no activity fee in that month.
   * `markedOn` is the club day the mark was made, which is what decides the same-day undo of a settled month.
   */
  activityPauses: Array<{ disciplineId: string; period: Period; markedOn: ClubDate }>;
  /** The scholarship in force this month and its last month (null: no expiry). Absent when the member holds none. */
  scholarship?: { name: string; through: Period | null };
  /** The next month's fees, offered only to an up-to-date member while that month costs the same. */
  advance?: OwedPeriod;
}

/**
 * Asks for a first-time registration. It carries no date on purpose: the service charges the registration
 * on the club-local day it takes the payment, so a client cannot backdate the enrollment to dodge the proration.
 */
export type RegistrationRequest = object;

export interface RegisterPaymentInput {
  concepts: readonly ChargeConcept[];
  method: PaymentMethod;
  registration?: RegistrationRequest;
  /**
   * Idempotency key (8 to 100 characters). The HTTP layer requires it; a service caller may omit it and
   * then gets no duplicate protection.
   */
  requestId?: string;
}

export interface PreviewOptions {
  registration?: RegistrationRequest;
}
