import { useId, useRef, useState } from 'react';
import type { PaymentMethod } from '../../payments/types/payment';
import { methodLabel, newRequestId, PAYMENT_METHODS } from '../../payments/utils/payment-format';
import { isDefinitiveRefusal } from '../../payments/utils/trial-class-format';
import { formatPesos } from '../../pricing/utils/pricing-format';
import { chargeCamp } from '../services/camp-charge-api';
import type { CampSeason } from '../types/camp';
import type { CampCharge, CampDiscount } from '../types/charge';
import type { CampEnrollment } from '../types/enrollment';
import { describeCampError, DISCOUNT_LABEL, MODALITY_LABEL } from '../utils/camp-labels';
import { campChargeAmount } from '../utils/camp-rules';

interface ChargeFormProps {
  enrollment: CampEnrollment;
  season: CampSeason;
  onCharged: (charge: CampCharge) => void;
}

/** One discount, the method, the amount they give and a confirmation before charging. */
export function ChargeForm({ enrollment, season, onCharged }: ChargeFormProps) {
  const [discount, setDiscount] = useState<CampDiscount>('none');
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const discountId = useId();
  // The idempotency key of the charge being prepared. It survives a failed attempt, so retrying the same
  // charge after a network error reuses it and can never charge twice; a stored or refused charge drops it.
  const pending = useRef<{ signature: string; requestId: string } | undefined>(undefined);

  const { listPrice, discountAmount, amount } = campChargeAmount(season, enrollment.modality, discount);
  // The member discount needs a linked member; the server also checks that it is active.
  const discounts = (Object.keys(DISCOUNT_LABEL) as CampDiscount[]).filter((option) => option !== 'member' || enrollment.memberId);

  function chooseDiscount(next: CampDiscount) {
    setFailure(undefined);
    setDiscount(next);
    if (next === 'cash') setMethod('cash');
  }

  async function handleConfirm() {
    if (method === '' || busy) return;
    const signature = `${discount}|${method}`;
    if (pending.current?.signature !== signature) pending.current = { signature, requestId: newRequestId() };
    setBusy(true);
    setFailure(undefined);
    try {
      const charge = await chargeCamp({ enrollmentId: enrollment.id, discount, method, requestId: pending.current.requestId });
      pending.current = undefined;
      onCharged(charge);
    } catch (error) {
      if (isDefinitiveRefusal(error)) pending.current = undefined;
      setFailure(describeCampError(error));
      setBusy(false);
    }
  }

  return (
    <>
      <fieldset className="payments-controls" disabled={confirming || busy}>
        <div className="form-field">
          <label htmlFor={discountId} className="form-field__label">Descuento</label>
          <select id={discountId} value={discount} onChange={(event) => chooseDiscount(event.target.value as CampDiscount)}>
            {discounts.map((option) => <option key={option} value={option}>{DISCOUNT_LABEL[option]}</option>)}
          </select>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Medio de pago">
          {PAYMENT_METHODS.map((option) => (
            <label key={option.value} className="segmented__option">
              <input
                type="radio"
                name="camp-method"
                checked={method === option.value}
                disabled={discount === 'cash' && option.value !== 'cash'}
                onChange={() => {
                  setFailure(undefined);
                  setMethod(option.value);
                }}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <dl className="detail-facts">
        <div className="detail-fact"><dt>Precio de lista</dt><dd data-testid="list-price">{formatPesos(listPrice)}</dd></div>
        <div className="detail-fact"><dt>Descuento</dt><dd data-testid="discount-amount">{formatPesos(discountAmount)}</dd></div>
        <div className="detail-fact"><dt>Total</dt><dd data-testid="total">{formatPesos(amount)}</dd></div>
      </dl>
      {confirming && method !== '' ? (
        <p className="members-page__notice">
          Se cobrarán {formatPesos(amount)} a {enrollment.firstName} {enrollment.lastName} (DNI {enrollment.dni}) por la colonia,{' '}
          {MODALITY_LABEL[enrollment.modality].toLowerCase()}, en {methodLabel(method)}.
        </p>
      ) : null}
      {failure ? <p className="form-alert" role="alert">{failure}</p> : null}
      <div className="member-form__actions">
        {confirming ? (
          <>
            <button type="button" className="button button--primary" disabled={busy} onClick={handleConfirm}>{busy ? 'Cobrando…' : 'Confirmar cobro'}</button>
            <button type="button" className="button button--secondary" disabled={busy} onClick={() => setConfirming(false)}>Volver</button>
          </>
        ) : (
          <button type="button" className="button button--primary" disabled={method === '' || amount < 1} onClick={() => { setFailure(undefined); setConfirming(true); }}>
            Cobrar
          </button>
        )}
      </div>
    </>
  );
}
