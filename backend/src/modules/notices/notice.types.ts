import type { AccountStanding } from '../payments/payment.types.js';
import type { MailSendState } from './notice.send-state.js';

/** What a notice sender needs to reach someone: a derived WhatsApp number and the text to send. */
export interface OutgoingNotice {
  number: string;
  message: string;
}

/** The ready-to-use result of preparing a notice: a link a secretary opens. A Business API sender would return a sent receipt instead. */
export interface PreparedNotice {
  link: string;
}

export interface NoticeSender {
  prepare(notice: OutgoingNotice): PreparedNotice;
}

export type NoticeRecipient = 'member' | 'guardian';

export interface DebtNotice {
  memberId: string;
  memberNumber: string;
  name: string;
  standing: Exclude<AccountStanding, 'up_to_date'>;
  /** Every owed month, due or not; kept for compatibility. The standing counts only `dueMonthCount`. */
  unpaidPeriodCount: number;
  /** Owed months already due: the ones that count toward the standing. */
  dueMonthCount: number;
  /** The owed month not yet due (at most the current one) and its due date, `YYYY-MM-DD`. */
  upcoming: { period: string; dueDate: string } | null;
  /** Pesos owed as of `asOf`; it changes with the surcharge tier of the payment date. */
  total: number;
  recipient: NoticeRecipient;
  recipientName: string;
  /** The number as stored for the recipient (the guardian's contact for a minor), so a secretary sees where it goes. */
  recipientContact: string;
  /** Null when no usable WhatsApp number could be derived. */
  link: string | null;
  numberIssue: boolean;
}

/** Whether the welcome can also go by email, and if not, why. The button is offered only when `available`. */
export type WelcomeEmailOffer =
  | {
      available: true;
      /** Where it would go, masked: `m***@gmail.com`. */
      maskedAddress: string;
      /** The last known send of this payment (kept in memory, lost on restart). Absent when none was tried. */
      lastSend?: MailSendState;
    }
  | { available: false; reason: 'mail_not_configured' | 'no_email' | 'guardian_without_email' };

/** The welcome sent after an enrollment payment: a minor's goes to the guardian, anyone else's to the member. */
export interface WelcomeNotice {
  memberId: string;
  recipient: NoticeRecipient;
  recipientName: string;
  /** Null when no usable WhatsApp number could be derived. */
  link: string | null;
  numberIssue: boolean;
  email: WelcomeEmailOffer;
}

/** What `POST /api/notices/welcome/:paymentId/email` answers once the mail server accepted the message. */
export interface WelcomeEmailSent {
  sent: true;
  maskedAddress: string;
  /** When the mail server accepted the message (ISO). */
  sentAt: string;
}

/** A member whose only unpaid month is the current one, which falls due soon. */
export type DueSoonNotice = Omit<DebtNotice, 'standing' | 'unpaidPeriodCount' | 'dueMonthCount' | 'upcoming'>;

export interface DueSoonList {
  asOf: string;
  /** First day of this month's notice window, `YYYY-MM-DD`. */
  opensOn: string;
  /** Last day of this month that can be paid without a surcharge. */
  dueDate: string;
  /** Whether `asOf` falls inside the window; `rows` is empty when it does not. */
  open: boolean;
  rows: DueSoonNotice[];
}

export interface DebtNoticeList {
  asOf: string;
  rows: DebtNotice[];
}
