import { useId, useState } from 'react';
import { toast } from 'sonner';
import { ModalDialog } from '../../members/components/ModalDialog';
import { ReceiptPdfLink } from '../../payments/components/ReceiptPdfLink';

type ReceiptSendFlowProps = {
  /** The wa.me link that carries the message text; the PDF cannot travel in it, so the secretary attaches it by hand. */
  whatsappLink: string;
  /** What the button that opens WhatsApp says. */
  sendLabel?: string;
  /** Its accessible name, which also says to whom. */
  sendName: string;
  /** Called once the secretary confirms the message was sent. */
  onFinish?: () => void;
} & (
  | { /** The payment whose receipt PDF is downloaded. */ paymentId: string; pdfHref?: never }
  | { /** Address of a receipt that is not a payment's. */ pdfHref: string; paymentId?: never }
);

/** Where the secretary is in the flow. Each stage unlocks the next control. */
type Stage = 'download' | 'send' | 'sent' | 'finished';

const STEPS = ['Descargar el PDF', 'Enviar por WhatsApp', 'Finalizar'] as const;
const STAGE_INDEX: Record<Stage, number> = { download: 0, send: 1, sent: 2, finished: 3 };

function stepState(stepIndex: number, stage: Stage): 'done' | 'current' | 'pending' {
  const current = STAGE_INDEX[stage];
  if (stepIndex < current) return 'done';
  return stepIndex === current ? 'current' : 'pending';
}

const STATE_TEXT = { done: 'hecho', current: 'paso actual', pending: 'pendiente' } as const;

/**
 * Guided receipt delivery: 1) download the PDF, 2) open WhatsApp, 3) confirm the message was sent.
 *
 * ASSUMPTION (not confirmed by the club): the document the owner calls the one to "download and send" is the
 * payment receipt, which RF-22 sends to the member by WhatsApp.
 *
 * LIMITATION: a download link click cannot tell whether the browser really saved the file (the user may cancel the
 * save dialog), so clicking the link is what marks step 1 as done. The same holds for WhatsApp: opening the link
 * does not prove the message left, which is why step 3 asks the secretary to confirm it.
 */
export function ReceiptSendFlow({ paymentId, pdfHref, whatsappLink, sendLabel = 'Enviar bienvenida por WhatsApp', sendName, onFinish }: ReceiptSendFlowProps) {
  const [stage, setStage] = useState<Stage>('download');
  const [confirming, setConfirming] = useState(false);
  const hintId = useId();
  const sendEnabled = stage !== 'download';

  function handleDownload() {
    // The click is not prevented: the browser still downloads the file through the link's own href.
    setStage((current) => (current === 'download' ? 'send' : current));
    toast.success('PDF descargado. Ya podés enviarlo por WhatsApp.');
  }

  function handleSend() {
    setStage((current) => (current === 'send' ? 'sent' : current));
    toast.success('WhatsApp abierto. Adjuntá el PDF y enviá el mensaje.');
  }

  function handleConfirmSent() {
    setConfirming(false);
    setStage('finished');
    toast.success('Envío finalizado.');
    onFinish?.();
  }

  return (
    <div className="receipt-flow">
      <ol className="receipt-flow__steps" aria-label="Pasos del envío del comprobante">
        {STEPS.map((label, index) => {
          const state = stepState(index, stage);
          return (
            <li key={label} className={`receipt-flow__step receipt-flow__step--${state}`} aria-current={state === 'current' ? 'step' : undefined}>
              <span className="receipt-flow__number" aria-hidden="true">{state === 'done' ? '✓' : index + 1}</span>
              <span>{label}<span className="visually-hidden"> ({STATE_TEXT[state]})</span></span>
            </li>
          );
        })}
      </ol>

      <div className="member-detail__actions">
        <ReceiptPdfLink {...(pdfHref === undefined ? { paymentId } : { href: pdfHref })} describedBy={hintId} onDownload={handleDownload} />
        {sendEnabled ? (
          <a
            className="button button--secondary notice-send"
            href={whatsappLink}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={sendName}
            onClick={handleSend}
          >
            {sendLabel}
          </a>
        ) : (
          // No href: the link cannot be followed until the PDF was downloaded. Stays focusable so a screen reader announces why.
          <a
            role="link"
            tabIndex={0}
            className="button button--secondary notice-send receipt-flow__send--disabled"
            aria-disabled="true"
            aria-label={sendName}
            aria-describedby={`${hintId}-locked`}
            onClick={(event) => event.preventDefault()}
          >
            {sendLabel}
          </a>
        )}
        {stage === 'sent' ? (
          <button type="button" className="button button--primary" aria-label="Finalizar envío por WhatsApp" onClick={() => setConfirming(true)}>
            Finalizar
          </button>
        ) : null}
      </div>

      <p className="member-form__hint" id={hintId}>Descargue el PDF y adjúntelo en WhatsApp junto al mensaje.</p>
      {stage === 'download' ? <p className="member-form__hint" id={`${hintId}-locked`}>Primero descargá el PDF.</p> : null}
      {stage === 'finished' ? <p className="receipt-flow__done" role="status">Envío finalizado.</p> : null}

      {confirming ? (
        <ModalDialog
          role="alertdialog"
          title="¿Enviaste el mensaje por WhatsApp?"
          description="Confirmá que el mensaje con el comprobante ya salió antes de cerrar el proceso."
          onClose={() => setConfirming(false)}
        >
          <div className="modal__actions">
            <button type="button" className="button button--primary" onClick={handleConfirmSent}>Sí, lo envié</button>
            <button type="button" className="button button--secondary" onClick={() => setConfirming(false)}>Todavía no</button>
          </div>
        </ModalDialog>
      ) : null}
    </div>
  );
}
