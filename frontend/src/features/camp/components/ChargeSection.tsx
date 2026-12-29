import { useState, type FormEvent } from 'react';
import { formatIsoDate } from '../../members/utils/member-format';
import { methodLabel } from '../../payments/utils/payment-format';
import { formatPesos } from '../../pricing/utils/pricing-format';
import type { CampSeasonState } from '../hooks/useCampSeason';
import { annulCampCharge, campReceiptPdfUrl } from '../services/camp-charge-api';
import type { CampCharge } from '../types/charge';
import type { CampEnrollment } from '../types/enrollment';
import { describeCampError, DISCOUNT_LABEL } from '../utils/camp-labels';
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

function chargeSummary(charge: CampCharge): string {
  return `Comprobante N.º ${charge.receiptNumber} del ${formatIsoDate(charge.date)} · ${methodLabel(charge.method)} · ${DISCOUNT_LABEL[charge.discount]}`;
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

  if (!open) {
    return (
      <div className="member-form__actions">
        <button type="button" className="button button--secondary" onClick={() => setOpen(true)}>Anular</button>
      </div>
    );
  }

  return (
    <form className="member-form" noValidate onSubmit={handleSubmit}>
      <label>
        Motivo de la anulación
        <textarea value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
      </label>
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
          <p className="payments-meta">{chargeSummary(live)}</p>
          <dl className="detail-facts">
            <div className="detail-fact"><dt>Importe</dt><dd>{formatPesos(live.amount)}</dd></div>
            <div className="detail-fact"><dt>Descuento aplicado</dt><dd>{formatPesos(live.discountAmount)}</dd></div>
          </dl>
          <div className="member-form__actions"><ReceiptLink id={live.id} /></div>
          {canAnnul ? <AnnulForm key={live.id} charge={live} onAnnulled={onChanged} /> : null}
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
          <h3 className="member-form__legend">Cobros anulados</h3>
          <ul className="payments-owed">
            {annulled.map((charge) => (
              <li key={charge.id}>
                {chargeSummary(charge)} · {formatPesos(charge.amount)}. Anulado: {charge.annulment!.reason} <ReceiptLink id={charge.id} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
