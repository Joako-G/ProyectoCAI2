import type { DebtNotice } from '../types/notice';
import { numberIssueLabel } from '../utils/notice-format';

/** Presentational: the WhatsApp link of one notice, or what to fix when its number cannot be used. */
export function NoticeLink({ notice }: { notice: Pick<DebtNotice, 'link' | 'recipient' | 'recipientName'> }) {
  return notice.link ? (
    <a className="button button--secondary notice-send" href={notice.link} target="_blank" rel="noopener noreferrer" aria-label={`Enviar por WhatsApp a ${notice.recipientName}`}>
      Enviar por WhatsApp
    </a>
  ) : (
    <span className="notice-issue">{numberIssueLabel(notice)}</span>
  );
}
