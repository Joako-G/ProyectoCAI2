import { useId, useState } from 'react';
import type { PaymentMethod } from '../../payments/types/payment';
import { methodLabel, PAYMENT_METHODS } from '../../payments/utils/payment-format';
import { formatPeriod, formatPesos } from '../../pricing/utils/pricing-format';
import type { RentalAgreement, RentalSpace, RentalTenant } from '../types/rental';
import { agreementFor, chargePeriods, currentPeriod, parseAmount, todayIso, type RentalFailure } from '../utils/rental-format';
import { AmountField } from './AmountField';
import { FormField } from './FormField';

export interface RentalChargeDraft {
  tenantId: string;
  spaceId: string;
  period: string;
  amount: number;
  method: PaymentMethod;
  transferReference?: string;
  transferDate?: string;
}

interface RentalChargeFormProps {
  /** The tenants that can be charged: the active ones. */
  tenants: RentalTenant[];
  /** The spaces that can be charged: the active ones. */
  spaces: RentalSpace[];
  agreements: RentalAgreement[];
  /** Fixes the method (Cobros records only transfers); omitted lets the user choose. */
  fixedMethod?: PaymentMethod;
  /** Resolves to undefined when the server stored the charge, or to why it did not; never rejects. */
  onCharge: (draft: RentalChargeDraft) => Promise<RentalFailure | undefined>;
}

const MAX_REFERENCE_LENGTH = 100;

/** Charge form of a rent: tenant, space, month and amount (from the agreement), the method, then a confirmation with the total. */
export function RentalChargeForm({ tenants, spaces, agreements, fixedMethod, onCharge }: RentalChargeFormProps) {
  // The month list and the latest transfer date are fixed when the form opens.
  const [now] = useState(() => new Date());
  const periods = chargePeriods(now);
  const [tenantId, setTenantId] = useState('');
  const [spaceId, setSpaceId] = useState('');
  const [period, setPeriod] = useState(currentPeriod(now));
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod | ''>(fixedMethod ?? '');
  const [reference, setReference] = useState('');
  const [transferDate, setTransferDate] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<RentalFailure>();
  const methodGroup = useId();

  const tenant = tenants.find(({ id }) => id === tenantId);
  const space = spaces.find(({ id }) => id === spaceId);
  const pesos = parseAmount(amount);
  const agreement = agreementFor(agreements, tenantId, spaceId);
  const complete = tenant !== undefined && space !== undefined && pesos !== undefined && method !== '';
  const errorOf = (field: string) => failure?.fieldErrors[field];

  // Any edit clears the last failure, so a stale message never sits next to changed data.
  function edit(update: () => void) {
    setFailure(undefined);
    update();
  }

  // The amount follows the agreement of the pair; a corrected amount lasts until the pair changes.
  function pick(nextTenantId: string, nextSpaceId: string) {
    setTenantId(nextTenantId);
    setSpaceId(nextSpaceId);
    const suggested = agreementFor(agreements, nextTenantId, nextSpaceId);
    setAmount(suggested ? String(suggested.monthlyAmount) : '');
  }

  function chooseMethod(next: PaymentMethod) {
    setMethod(next);
    if (next !== 'transfer') {
      setReference('');
      setTransferDate('');
    }
  }

  async function handleConfirm() {
    if (!complete || busy) return;
    setBusy(true);
    setFailure(undefined);
    const transfer = method === 'transfer';
    const failed = await onCharge({
      tenantId,
      spaceId,
      period,
      amount: pesos,
      method,
      ...(transfer && reference.trim() ? { transferReference: reference.trim() } : {}),
      ...(transfer && transferDate ? { transferDate } : {}),
    });
    setBusy(false);
    if (!failed) {
      pick('', '');
      setPeriod(currentPeriod(now));
      setMethod(fixedMethod ?? '');
      setReference('');
      setTransferDate('');
      setConfirming(false);
      return;
    }
    setFailure(failed);
    // A rejected field goes back to editing; any other failure keeps the confirmation so the same charge can be retried.
    if (Object.keys(failed.fieldErrors).length > 0) setConfirming(false);
  }

  return (
    <>
      <fieldset className="payments-controls" disabled={confirming || busy}>
        <FormField label="Inquilino" error={errorOf('tenantId')}>
          {(control) => (
            <select {...control} value={tenantId} onChange={(event) => edit(() => pick(event.target.value, spaceId))}>
              <option value="">Elija un inquilino</option>
              {tenants.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          )}
        </FormField>
        <FormField label="Espacio" error={errorOf('spaceId')}>
          {(control) => (
            <select {...control} value={spaceId} onChange={(event) => edit(() => pick(tenantId, event.target.value))}>
              <option value="">Elija un espacio</option>
              {spaces.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          )}
        </FormField>
        <FormField label="Mes" error={errorOf('period')}>
          {(control) => (
            <select {...control} value={period} onChange={(event) => edit(() => setPeriod(event.target.value))}>
              {periods.map((option) => <option key={option} value={option}>{formatPeriod(option)}</option>)}
            </select>
          )}
        </FormField>
        <div>
          <AmountField label="Importe" value={amount} error={errorOf('amount')} onChange={(value) => edit(() => setAmount(value))} />
          {agreement ? <p className="payments-meta">Importe del convenio vigente: {formatPesos(agreement.monthlyAmount)}. Puede corregirlo.</p> : null}
          {tenantId && spaceId && !agreement ? <p className="payments-meta">Sin convenio activo: ingrese el importe.</p> : null}
        </div>
        {fixedMethod ? (
          <p className="payments-meta">Medio de pago: <strong>{methodLabel(fixedMethod)}</strong></p>
        ) : (
          <>
            <span className="form-field__label">Medio de pago</span>
            <div className="segmented" role="radiogroup" aria-label="Medio de pago">
              {PAYMENT_METHODS.map((option) => (
                <label key={option.value} className="segmented__option">
                  <input type="radio" name={methodGroup} value={option.value} checked={method === option.value} onChange={() => edit(() => chooseMethod(option.value))} />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </>
        )}
        {errorOf('method') ? <p className="form-field__error">{errorOf('method')}</p> : null}
        {method === 'transfer' ? (
          <>
            <FormField label="Referencia bancaria" error={errorOf('transferReference')}>
              {(control) => <input {...control} type="text" autoComplete="off" maxLength={MAX_REFERENCE_LENGTH} value={reference} onChange={(event) => edit(() => setReference(event.target.value))} />}
            </FormField>
            <FormField label="Fecha de la transferencia" error={errorOf('transferDate')}>
              {(control) => <input {...control} type="date" max={todayIso(now)} value={transferDate} onChange={(event) => edit(() => setTransferDate(event.target.value))} />}
            </FormField>
          </>
        ) : null}
      </fieldset>

      {confirming && tenant && space && pesos !== undefined && method !== '' ? (
        <p className="members-page__notice">
          Se cobrarán {formatPesos(pesos)} a {tenant.name} por el alquiler de {space.name} de {formatPeriod(period)}, en {methodLabel(method)}.
        </p>
      ) : null}
      {failure ? <p className="form-alert" role="alert">{failure.message}</p> : null}
      <div className="member-form__actions">
        {confirming ? (
          <>
            <button type="button" className="button button--primary" disabled={busy} onClick={handleConfirm}>{busy ? 'Cobrando…' : 'Confirmar cobro'}</button>
            <button type="button" className="button button--secondary" disabled={busy} onClick={() => setConfirming(false)}>Volver</button>
          </>
        ) : (
          <button type="button" className="button button--primary" disabled={!complete} onClick={() => { setFailure(undefined); setConfirming(true); }}>
            Cobrar alquiler
          </button>
        )}
      </div>
    </>
  );
}
