import { useState, type FormEvent } from 'react';
import { formatIsoDate } from '../../members/utils/member-format';
import { methodLabel } from '../../payments/utils/payment-format';
import { formatPesos } from '../../pricing/utils/pricing-format';
import type { CampSeasonState } from '../hooks/useCampSeason';
import { annulCampCharge, campReceiptPdfUrl } from '../services/camp-charge-api';
import type { CampCharge } from '../types/charge';
import type { CampEnrollment } from '../types/enrollment';
import { describeCampError } from '../utils/camp-labels';
import { CampReceiptSend } from './CampReceiptSend';
import { ChargeForm } from './ChargeForm';
import { ReadNotice } from './ReadNotice';

interface ChargeSectionProps {
  enrollment: CampEnrollment;
  /** Every charge of the enrollment, newest first, annulled ones included. */
  charges: CampCharge[];
  season: CampSeasonState;
  canCollect: boolean;
  canAnnul: boolean;
  onRetrySeason: () => void;
  /** Reads the charges again. */
  onChanged: () => void;
}

function ReceiptLink({ id }: { id: string }) {
  return <a className="button button--secondary" href={campReceiptPdfUrl(id)} download>Ver comprobante</a>;
}

/** The live charge as the receipt it is: number, date, what was paid and how. */
function Receipt({ charge }: { charge: CampCharge }) {
  return (
    <div className="camp-receipt">
      <p className="camp-receipt__number">{`Comprobante N.º ${charge.receiptNumber}`}</p>
      <p className="camp-receipt__amount">{formatPesos(charge.amount)}</p>
      <dl className="camp-bill">
        <div><dt>Fecha</dt><dd>{formatIsoDate(charge.date)}</dd></div>
        <div><dt>Medio de pago</dt><dd>{methodLabel(charge.method)}</dd></div>
        <div><dt>{charge.modalityName}</dt><dd>{formatPesos(charge.listPrice)}</dd></div>
        {charge.discountName ? <div><dt>{charge.discountName}</dt><dd>{`− ${formatPesos(charge.discountAmount)}`}</dd></div> : null}
      </dl>
    </div>
  );
}

function AnnulForm({ charge, onAnnulled }: { charge: CampCharge; onAnnulled: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (reason.trim() === '') {
      setError('Indique el motivo de la anulación.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await annulCampCharge(charge.id, reason.trim());
      onAnnulled();
    } catch (failure) {
      setError(describeCampError(failure));
      setBusy(false);
    }
  }

  if (!open) return <button type="button" className="button camp-link camp-link--danger camp-annul" onClick={() => setOpen(true)}>Anular</button>;

  return (
    <form className="member-form member-form--desk camp-form camp-annul-form" noValidate onSubmit={handleSubmit}>
      <div className="form-field">
        <label htmlFor="camp-annul-reason" className="form-field__label">Motivo de la anulación</label>
        <textarea id="camp-annul-reason" rows={3} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
      </div>
      {error ? <p className="form-alert" role="alert">{error}</p> : null}
      <div className="member-form__actions">
        <button type="submit" className="button button--primary" disabled={busy}>{busy ? 'Anulando…' : 'Confirmar anulación'}</button>
        <button type="button" className="button button--secondary" disabled={busy} onClick={() => setOpen(false)}>Cancelar</button>
      </div>
    </form>
  );
}

/** "Cobro": the live charge with its receipt and annulment, or the form to take it; annulled ones stay as history. */
export function ChargeSection({ enrollment, charges, season, canCollect, canAnnul, onRetrySeason, onChanged }: ChargeSectionProps) {
  const [justCharged, setJustCharged] = useState<number>();
  const [sending, setSending] = useState(false);
  const live = charges.find((charge) => !charge.annulment);
  const annulled = charges.filter((charge) => charge.annulment);

  return (
    <section className="card payments-section" aria-label="Cobro">
      <h2 className="payments-section__title">Cobro</h2>
      {live ? (
        <>
          {justCharged === live.receiptNumber ? (
            <p className="pricing-notice" role="status">Cobro registrado. Comprobante N.º {live.receiptNumber}.</p>
          ) : null}
          <Receipt charge={live} />
          {sending ? (
            <CampReceiptSend key={`send-${live.id}`} chargeId={live.id} childName={enrollment.firstName} />
          ) : (
            <div className="camp-pay">
              <button type="button" className="button button--primary" onClick={() => setSending(true)}>Enviar por WhatsApp</button>
              <ReceiptLink id={live.id} />
            </div>
          )}
          {canAnnul ? <AnnulForm key={`annul-${live.id}`} charge={live} onAnnulled={() => { setSending(false); onChanged(); }} /> : null}
        </>
      ) : !canCollect ? (
        <p className="payments-meta">Sin cobro registrado.</p>
      ) : season.phase !== 'ready' ? (
        <ReadNotice state={season} loading="Cargando aranceles…" failed="No se pudieron cargar los aranceles." onRetry={onRetrySeason} />
      ) : (
        <ChargeForm
          enrollment={enrollment}
          season={season.season}
          onCharged={(charge) => {
            setJustCharged(charge.receiptNumber);
            onChanged();
          }}
        />
      )}
      {annulled.length > 0 ? (
        <>
          <h3 className="camp-annulled__title">Cobros anulados</h3>
          <ul className="camp-annulled">
            {annulled.map((charge) => (
              <li key={charge.id}>
                <span className="camp-annulled__line"><strong>{`N.º ${charge.receiptNumber}`}</strong><s>{formatPesos(charge.amount)}</s></span>
                <span>{`${formatIsoDate(charge.date)}, ${methodLabel(charge.method)}. Anulado: ${charge.annulment!.reason}`}</span>
                <a className="camp-annulled__link" href={campReceiptPdfUrl(charge.id)} download aria-label={`Ver comprobante anulado N.º ${charge.receiptNumber}`}>Ver comprobante</a>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
