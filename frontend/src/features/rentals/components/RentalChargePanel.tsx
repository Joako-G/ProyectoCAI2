import { useRef, useState } from 'react';
import { ReceiptPdfLink } from '../../payments/components/ReceiptPdfLink';
import type { PaymentMethod } from '../../payments/types/payment';
import { newRequestId } from '../../payments/utils/payment-format';
import { isDefinitiveRefusal } from '../../payments/utils/trial-class-format';
import { useRentalCatalog } from '../hooks/useRentalCatalog';
import { chargeRental, rentalReceiptPdfUrl } from '../services/rentals-api';
import type { RentalCharge } from '../types/rental';
import { describeRentalError } from '../utils/rental-format';
import { RentalChargeForm, type RentalChargeDraft } from './RentalChargeForm';

interface RentalChargePanelProps {
  /** Fixes the payment method of every charge; Cobros records only transfers. */
  fixedMethod?: PaymentMethod;
  /** Heading and region name; defaults to the general charge. */
  title?: string;
}

/** Container of the rent charge: reads the catalog, sends the charge with its idempotency key and shows the receipt. */
export function RentalChargePanel({ fixedMethod, title = 'Cobrar alquiler' }: RentalChargePanelProps) {
  const { state, reload } = useRentalCatalog();
  const [receipt, setReceipt] = useState<RentalCharge>();
  // The idempotency key of the charge being prepared. It survives a failed attempt, so retrying the same
  // charge after a network error reuses it and can never charge twice; a stored or refused charge drops it.
  const pending = useRef<{ signature: string; requestId: string } | undefined>(undefined);

  function requestIdFor(draft: RentalChargeDraft): string {
    const signature = JSON.stringify(draft);
    if (pending.current?.signature !== signature) pending.current = { signature, requestId: newRequestId() };
    return pending.current.requestId;
  }

  async function handleCharge(draft: RentalChargeDraft) {
    setReceipt(undefined);
    try {
      const charged = await chargeRental({ ...draft, requestId: requestIdFor(draft) });
      pending.current = undefined;
      setReceipt(charged);
      return undefined;
    } catch (error) {
      if (isDefinitiveRefusal(error)) pending.current = undefined;
      return describeRentalError(error);
    }
  }

  const tenants = state.phase === 'ready' ? state.tenants.filter(({ active }) => active) : [];
  const spaces = state.phase === 'ready' ? state.spaces.filter(({ active }) => active) : [];

  return (
    <section className="card payments-section" aria-label={title}>
      <h2 className="payments-section__title">{title}</h2>
      {receipt ? (
        <p className="members-page__notice" role="status">
          Alquiler cobrado. Comprobante N.º {receipt.receiptNumber}. <ReceiptPdfLink href={rentalReceiptPdfUrl(receipt.id)} />
        </p>
      ) : null}
      {state.phase === 'loading' ? <p className="members-page__notice" role="status">Cargando inquilinos y espacios…</p> : null}
      {state.phase === 'error' ? (
        <div className="members-page__notice members-page__notice--error" role="alert">
          <p><strong>No se pudieron cargar los inquilinos y espacios.</strong> {state.message}</p>
          <button type="button" className="button button--secondary" onClick={reload}>Reintentar</button>
        </div>
      ) : null}
      {state.phase === 'ready' && (tenants.length === 0 || spaces.length === 0) ? (
        <p className="members-page__notice">Para cobrar un alquiler hace falta al menos un inquilino y un espacio activos.</p>
      ) : null}
      {state.phase === 'ready' && tenants.length > 0 && spaces.length > 0 ? (
        <RentalChargeForm tenants={tenants} spaces={spaces} agreements={state.agreements} fixedMethod={fixedMethod} onCharge={handleCharge} />
      ) : null}
    </section>
  );
}
