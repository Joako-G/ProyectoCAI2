/** Mirrors `AccountStanding` in backend/src/modules/payments/payment.types.ts. */
export type AccountStanding = 'up_to_date' | 'debtor' | 'deregistered';

/** Mirrors `DebtorRow` in backend/src/modules/standings/standing.types.ts. Dates are `YYYY-MM-DD`. */
export interface DebtorRow {
  memberId: string;
  memberNumber: string;
  name: string;
  standing: Exclude<AccountStanding, 'up_to_date'>;
  /** From the last run: the oldest due unpaid month's due date (debtor) or the deregistration date. */
  since: string;
  /** From the last run: months that were due and unpaid. */
  dueMonths: number;
  /** Pesos owed as of today; 0 when the member owes nothing now. */
  totalOwed: number;
  lastPayment: string | null;
  /** Null when there is no notice or no usable WhatsApp number. */
  link: string | null;
  recipient: 'member' | 'guardian' | null;
  recipientName: string | null;
  numberIssue: boolean;
}

export interface DebtorList {
  /** ISO instant of the last run, or null before the first one. */
  evaluatedAt: string | null;
  rows: DebtorRow[];
}

/** Mirrors `StandingChange` in backend/src/modules/standings/standing.types.ts. */
export interface StandingChange {
  memberId: string;
  /** Null for a member's first evaluation. */
  from: AccountStanding | null;
  to: AccountStanding;
  /** Club-local date of the run that saw the change. */
  on: string;
  recordedAt: string;
}

/** What `POST /api/standings/refresh` answers. */
export interface RefreshResult {
  evaluatedAt: string;
  changed: number;
}
