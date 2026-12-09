/** Mirrors `DebtNotice` in backend/src/modules/notices/notice.types.ts. */
export interface DebtNotice {
  memberId: string;
  memberNumber: string;
  name: string;
  standing: 'debtor' | 'deregistered';
  /** Every owed month, due or not. */
  unpaidPeriodCount: number;
  /** Owed months already due: the ones that count toward the standing. */
  dueMonthCount: number;
  /** The owed month not yet due and its due date, `YYYY-MM-DD`. */
  upcoming: { period: string; dueDate: string } | null;
  /** Pesos owed as of the list date; it changes with the surcharge tier of the payment date. */
  total: number;
  recipient: 'member' | 'guardian';
  recipientName: string;
  /** The number as stored for the recipient (the guardian's contact for a minor). */
  recipientContact: string;
  /** Null when the server could not derive a usable WhatsApp number. */
  link: string | null;
  numberIssue: boolean;
}

export interface DebtNoticeList {
  asOf: string;
  rows: DebtNotice[];
}

/** Mirrors `WelcomeEmailOffer`: whether the welcome can also go by email. */
export type WelcomeEmailOffer =
  | { available: true; /** Where it would go, masked: `m***@gmail.com`. */ maskedAddress: string; /** The last known send, kept in server memory. */ lastSend?: EmailLastSend }
  | { available: false; reason: 'mail_not_configured' | 'no_email' | 'guardian_without_email' };

/** Mirrors `MailSendState` in backend/src/modules/notices/notice.send-state.ts. `at` is an ISO date, `to` the masked address. */
export interface EmailLastSend {
  status: 'sending' | 'sent' | 'uncertain';
  at: string;
  to: string;
}

/** Mirrors `WelcomeEmailSent` in backend/src/modules/notices/notice.types.ts. */
export interface WelcomeEmailSent {
  sent: true;
  maskedAddress: string;
  /** When the mail server accepted the message (ISO). */
  sentAt: string;
}

/** Mirrors `WelcomeNotice` in backend/src/modules/notices/notice.types.ts. */
export interface WelcomeNotice {
  memberId: string;
  recipient: 'member' | 'guardian';
  recipientName: string;
  /** Null when the server could not derive a usable WhatsApp number. */
  link: string | null;
  numberIssue: boolean;
  /** Missing in the answer of an older server: treated as not available. */
  email?: WelcomeEmailOffer;
}

/** Mirrors `DueSoonNotice` in backend/src/modules/notices/notice.types.ts. */
export type DueSoonNotice = Omit<DebtNotice, 'standing' | 'unpaidPeriodCount' | 'dueMonthCount' | 'upcoming'>;

export interface DueSoonList {
  asOf: string;
  /** First day of this month's notice window, `YYYY-MM-DD`. */
  opensOn: string;
  dueDate: string;
  /** Whether `asOf` falls inside the window; `rows` is empty when it does not. */
  open: boolean;
  rows: DueSoonNotice[];
}
