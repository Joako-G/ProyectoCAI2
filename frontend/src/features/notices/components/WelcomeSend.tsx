import { ReceiptPdfLink } from '../../payments/components/ReceiptPdfLink';
import { useWelcomeNotice } from '../hooks/useWelcomeNotice';
import { ReceiptSendFlow } from './ReceiptSendFlow';
import { WelcomeEmailSend } from './WelcomeEmailSend';
import { numberIssueLabel } from '../utils/notice-format';

/** Without a usable WhatsApp link there is nothing to sequence: the receipt can still be downloaded. */
function ReceiptDownloadOnly({ paymentId }: { paymentId: string }) {
  return (
    <>
      <div className="member-detail__actions">
        <ReceiptPdfLink paymentId={paymentId} describedBy="receipt-pdf-hint" />
      </div>
      <p className="member-form__hint" id="receipt-pdf-hint">Descargue el PDF y adjúntelo en WhatsApp junto al mensaje.</p>
    </>
  );
}

interface WelcomeSendProps {
  paymentId: string;
}

/** Sends the welcome with the enrollment receipt through a WhatsApp link the secretary opens by hand, and by email when the club has a mailbox and the recipient an address. */
export function WelcomeSend({ paymentId }: WelcomeSendProps) {
  const { state, retry } = useWelcomeNotice(paymentId);

  if (state.phase === 'loading') return <p className="members-page__notice" role="status">Preparando el mensaje de bienvenida…</p>;
  if (state.phase === 'error') {
    return (
      <>
        <div className="members-page__notice members-page__notice--error" role="alert">
          <p>No se pudo preparar el mensaje de bienvenida.</p>
          <button type="button" className="button button--secondary" onClick={retry}>Reintentar</button>
        </div>
        <ReceiptDownloadOnly paymentId={paymentId} />
      </>
    );
  }

  const { notice } = state;
  return (
    <>
      {notice.link ? (
        <ReceiptSendFlow paymentId={paymentId} whatsappLink={notice.link} sendName={`Enviar bienvenida por WhatsApp a ${notice.recipientName}`} />
      ) : (
        <>
          <p className="notice-issue" role="status">{numberIssueLabel(notice)}</p>
          <ReceiptDownloadOnly paymentId={paymentId} />
        </>
      )}
      {notice.email?.available ? <WelcomeEmailSend paymentId={paymentId} maskedAddress={notice.email.maskedAddress} lastSend={notice.email.lastSend} /> : null}
    </>
  );
}
