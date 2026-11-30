import type { ClubDate } from '../payments/charge.types.js';
import type { AccountStanding } from '../payments/payment.types.js';

/**
 * What the last run stored about one active member. The field is `standing`, never `status`: the member's `status`
 * is administrative (active or inactive) and this is the state of the account.
 */
export interface StoredStanding {
  standing: AccountStanding;
  /**
   * Debtor: the due date of the oldest unpaid month. Deregistered: the date of the open deregistration record.
   * Up to date: the day the run first saw the member up to date (the payments do not say when the last debt was settled cheaply).
   */
  since: ClubDate;
  /** Months that were due and unpaid when the run looked. */
  dueMonths: number;
  /** Date of the member's latest payment that is not annulled, or null when there is none. */
  lastPaymentOn: ClubDate | null;
}

/** One change of standing, kept with no expiry. A member's first evaluation has `from: null`. */
export interface StandingChange {
  memberId: string;
  from: AccountStanding | null;
  to: AccountStanding;
  /** Club-local date of the run that saw the change. */
  on: ClubDate;
  /** ISO instant the entry was written. */
  recordedAt: string;
}

/** The whole `standings.json`: a read model for the Morosos section and the history, never an input to Cobros or access. */
export interface StandingsData {
  /** ISO instant of the last run, or null before the first one. */
  evaluatedAt: string | null;
  /** Active members as of the last run, by member id; inactive members are not kept. */
  members: Record<string, StoredStanding>;
  history: StandingChange[];
}

/** One row of the Morosos section. Everything up to `lastPayment` comes from the last run; the amount and the link are live. */
export interface DebtorRow {
  memberId: string;
  memberNumber: string;
  name: string;
  standing: Exclude<AccountStanding, 'up_to_date'>;
  since: ClubDate;
  dueMonths: number;
  /** Pesos owed as of today, priced like the debt notices; 0 when the member owes nothing now. */
  totalOwed: number;
  lastPayment: ClubDate | null;
  /** The WhatsApp link of the debt notice, or null when there is no notice or no usable number. */
  link: string | null;
  recipient: 'member' | 'guardian' | null;
  recipientName: string | null;
  numberIssue: boolean;
}

export interface DebtorList {
  evaluatedAt: string | null;
  rows: DebtorRow[];
}
