// Mirrors the backend response shapes (backend/src/modules/payments/payment.types.ts and charge.types.ts).
/** A month as `YYYY-MM`. */
export type Period = string;

export type PaymentMethod = 'cash' | 'debit' | 'qr' | 'transfer';

/** One payable concept; the client never sends amounts, only what is being paid. */
export type ChargeConcept =
  | { kind: 'enrollment' }
  | { kind: 'socialFee'; period: Period }
  | { kind: 'activityFee'; period: Period; disciplineId: string }
  /** Classes of one discipline, charged on enrolling instead of the month's fees. */
  | { kind: 'classPass'; period: Period; disciplineId: string; quantity: number }
  | { kind: 'carnetReplacement' };

export type OwedConcept = Extract<ChargeConcept, { kind: 'socialFee' | 'activityFee' }>;

export type ChargeLineKind = 'enrollment' | 'socialFee' | 'activityFee' | 'activitySurcharge' | 'classPass' | 'carnetReplacement';

export interface ChargeLine {
  kind: ChargeLineKind;
  period: Period;
  disciplineId?: string;
  /** Whole pesos. */
  amount: number;
  /** Set when a scholarship reduced the line: the part it covered, and its name that day. */
  covered?: number;
  scholarship?: string;
  prorated?: boolean;
  /** How many classes a `classPass` line pays for. */
  quantity?: number;
}

export interface Charge {
  lines: ChargeLine[];
  total: number;
}

/** The classes of one discipline a new member pays instead of the month. */
export interface ClassSelection {
  disciplineId: string;
  quantity: number;
}

/** What a new member would pay. `classPrice` (one class) is present only on the days the club offers to enroll by class. */
export interface EnrollmentPreview extends Charge {
  classPrice?: number;
}

export interface PaymentAnnulment {
  reason: string;
  annulledBy: string;
  annulledAt: string;
}

export interface Payment {
  id: string;
  receiptNumber: number;
  memberId: string;
  method: PaymentMethod;
  /** Club-local `YYYY-MM-DD`. */
  paymentDate: string;
  lines: ChargeLine[];
  total: number;
  createdBy: string;
  createdAt: string;
  annulment?: PaymentAnnulment;
}

export interface OwedPeriod {
  period: Period;
  concepts: OwedConcept[];
}

export type AccountStanding = 'up_to_date' | 'debtor' | 'deregistered';

/** A time a secretary deactivated the member, with the debt it ended: written down for good and never collected. */
export interface PastDeactivation {
  /** `YYYY-MM-DD`. */
  on: string;
  reason: string;
  lines: ChargeLine[];
  total: number;
  /** The day they registered again; null until then. */
  returnedOn: string | null;
}

export interface MemberAccount {
  memberId: string;
  asOf: string;
  standing: AccountStanding;
  /** Every owed month, due or not. The standing counts only `dueMonthCount`. */
  unpaidPeriodCount: number;
  /** Owed months already due: the ones that count toward the standing. */
  dueMonthCount: number;
  /** The owed month not yet due (at most the current one) and its due date, `YYYY-MM-DD`. */
  upcoming: { period: Period; dueDate: string } | null;
  owed: OwedPeriod[];
  /** False once the enrollment fee was paid, and while a deregistered member still owes the old debt. */
  enrollmentAvailable: boolean;
  /** The current month's fees, present only when a deregistered member with the old debt paid may register again. */
  reregistration?: OwedPeriod;
  /** The member's deactivations, newest first; absent when there was none. */
  deactivations?: PastDeactivation[];
  /** The next month's fees, present only when an up-to-date member may pay it in advance. */
  advance?: OwedPeriod;
  /** The scholarship in force this month and its last month (null: no expiry). */
  scholarship?: { name: string; through: Period | null };
  /** The current month's marks of months without activity: those disciplines owe no activity fee this month. */
  activityPauses: ActivityPauseMark[];
}

/** A discipline marked as without activity for a month: that month owes its social fee but not its activity fee. */
export interface ActivityPauseMark {
  disciplineId: string;
  period: Period;
  /** The club day the mark was made: a settled month can still be undone on that day, so a mis-click is fixable. */
  markedOn: string;
}

/** What `POST /api/payments/members/:id/activity-pauses` stores and answers. */
export interface ActivityPause extends ActivityPauseMark {
  id: string;
  memberId: string;
  markedBy: string;
  /** ISO instant. */
  markedAt: string;
}

/** Body of `POST /api/payments/preview`; `registration: {}` marks a first-time registration. */
export interface PreviewRequest {
  memberId: string;
  concepts: ChargeConcept[];
  registration?: Record<string, never>;
}

/** What the form decides; the container adds the idempotency key. */
export interface RegisterDraft extends PreviewRequest {
  method: PaymentMethod;
}

/**
 * Body of `POST /api/payments`. `requestId` (8 to 100 characters) is one key per prepared cobro: a retry
 * with the same key and concepts returns the payment already created instead of charging again.
 */
export interface RegisterRequest extends RegisterDraft {
  requestId: string;
}
