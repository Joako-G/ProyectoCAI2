import { useRef, useState } from 'react';
import type { PaymentMethod } from '../../payments/types/payment';
import { methodLabel, newRequestId, PAYMENT_METHODS } from '../../payments/utils/payment-format';
import { isDefinitiveRefusal } from '../../payments/utils/trial-class-format';
import { formatPesos } from '../../pricing/utils/pricing-format';
import { chargeCamp } from '../services/camp-charge-api';
import type { CampSeason } from '../types/camp';
import { NO_DISCOUNT, type CampCharge } from '../types/charge';
import type { CampEnrollment } from '../types/enrollment';
import { describeCampError } from '../utils/camp-labels';
import { campChargeAmount, discountAmountOf } from '../utils/camp-rules';
import { CampChoice } from './CampChoice';

interface ChargeFormProps {
  enrollment: CampEnrollment;
  season: CampSeason;
  onCharged: (charge: CampCharge) => void;
}

/** One discount, the method, the amount they give and a confirmation before charging. */
export function ChargeForm({ enrollment, season, onCharged }: ChargeFormProps) {
  const [discount, setDiscount] = useState(NO_DISCOUNT);
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  // The idempotency key of the charge being prepared. It survives a failed attempt, so retrying the same
  // charge after a network error reuses it and can never charge twice; a stored or refused charge drops it.
  const pending = useRef<{ signature: string; requestId: string } | undefined>(undefined);

  const amounts = campChargeAmount(season, enrollment, discount);
  if (!amounts) {
    return (
      <p className="camp-note">
        {`«${enrollment.modalityName}» ya no tiene precio en la temporada. Para cobrar, edite la inscripción y elija otra modalidad.`}
      </p>
    );
  }
  const { listPrice, discountAmount, amount } = amounts;
  const needsCash = (id: string) => season.discounts.some((rule) => rule.id === id && rule.condition === 'cash');
  // A discount for members needs a linked member; the server also checks that it is active.
  const discounts = season.discounts
    .filter(({ condition }) => condition !== 'member' || enrollment.memberId)
    .map((rule) => {
      const saving = discountAmountOf(rule, listPrice);
      const usable = saving < listPrice;
      return { value: rule.id, title: rule.name, amount: usable ? `− ${formatPesos(saving)}` : 'Supera el precio', disabled: !usable };
    });

  function chooseDiscount(next: string) {
    setFailure(undefined);
    setDiscount(next);
    if (needsCash(next)) setMethod('cash');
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
        {discounts.length > 0 ? (
          <CampChoice label="Descuento" options={[{ value: NO_DISCOUNT, title: 'Sin descuento' }, ...discounts]} value={discount} onChange={chooseDiscount} />
        ) : null}
        <p className="form-field__label" aria-hidden="true">Medio de pago</p>
        <div className="segmented" role="radiogroup" aria-label="Medio de pago">
          {PAYMENT_METHODS.map((option) => (
            <label key={option.value} className="segmented__option">
              <input
                type="radio"
                name="camp-method"
                checked={method === option.value}
                disabled={needsCash(discount) && option.value !== 'cash'}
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
      <dl className="camp-bill">
        <div><dt>{enrollment.modalityName}</dt><dd data-testid="list-price">{formatPesos(listPrice)}</dd></div>
        <div><dt>Descuento</dt><dd data-testid="discount-amount">{discountAmount > 0 ? `− ${formatPesos(discountAmount)}` : formatPesos(0)}</dd></div>
        <div className="camp-bill__total"><dt>Total</dt><dd data-testid="total">{formatPesos(amount)}</dd></div>
      </dl>
      {confirming && method !== '' ? (
        <p className="camp-note">
          Se cobrarán {formatPesos(amount)} a {enrollment.firstName} {enrollment.lastName} (DNI {enrollment.dni}) por la colonia,{' '}
          {enrollment.modalityName.toLowerCase()}, en {methodLabel(method)}.
        </p>
      ) : null}
      {failure ? <p className="form-alert" role="alert">{failure}</p> : null}
      <div className="camp-pay">
        {confirming ? (
          <>
            <button type="button" className="button button--primary" disabled={busy} onClick={handleConfirm}>{busy ? 'Cobrando…' : 'Confirmar cobro'}</button>
            <button type="button" className="button button--secondary" disabled={busy} onClick={() => setConfirming(false)}>Volver</button>
          </>
        ) : (
          <button type="button" className="button button--primary" aria-describedby={method === '' ? 'camp-method-hint' : undefined} disabled={method === '' || amount < 1} onClick={() => { setFailure(undefined); setConfirming(true); }}>
            Cobrar
          </button>
        )}
      </div>
      {method === '' ? <p id="camp-method-hint" className="camp-section__hint">Elija el medio de pago para cobrar.</p> : null}
    </>
  );
}
