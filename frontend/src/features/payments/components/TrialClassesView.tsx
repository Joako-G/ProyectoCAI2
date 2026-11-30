import { useRef, useState } from 'react';
import { catalogDisciplines, useDisciplineCatalog } from '../../disciplines/hooks/useDisciplineCatalog';
import { useTrialClasses } from '../hooks/useTrialClasses';
import { annulTrialClass, chargeTrialClass, trialClassReceiptPdfUrl } from '../services/trial-classes-api';
import type { TrialClass, TrialClassFilters, TrialClassPrefill } from '../types/trial-class';
import { newRequestId } from '../utils/payment-format';
import { chargeableDisciplines, describeTrialClassError, isDefinitiveRefusal } from '../utils/trial-class-format';
import { ReceiptPdfLink } from './ReceiptPdfLink';
import { TrialClassForm, type TrialClassDraft } from './TrialClassForm';
import { TrialClassHistory } from './TrialClassHistory';

interface TrialClassesViewProps {
  /** Whether the user may charge trial classes (`payments:collect`). */
  canCollect: boolean;
  /** Whether the user may annul them (`payments:annul`). */
  canAnnul: boolean;
  /** Opens the charge form already filled, for example with the DNI that Cobros searched. */
  prefill?: TrialClassPrefill;
}

/** Container of the trial classes: the charge form with its receipt, and the history, re-read after every write. */
export function TrialClassesView({ canCollect, canAnnul, prefill }: TrialClassesViewProps) {
  const catalog = useDisciplineCatalog();
  const disciplines = catalogDisciplines(catalog);
  const [filters, setFilters] = useState<TrialClassFilters>({ dni: '', disciplineId: '' });
  const { state, reload } = useTrialClasses(filters);
  const [receipt, setReceipt] = useState<TrialClass>();
  const [annulError, setAnnulError] = useState<string>();
  // The idempotency key of the charge being prepared. It survives a failed attempt, so retrying the same
  // charge after a network error reuses it and can never charge twice; a stored or refused charge drops it.
  const pending = useRef<{ signature: string; requestId: string } | undefined>(undefined);

  const chargeable = chargeableDisciplines(disciplines);

  function requestIdFor(draft: TrialClassDraft): string {
    const signature = [draft.dni, draft.firstName, draft.lastName, draft.disciplineId, draft.method].join('|');
    if (pending.current?.signature !== signature) pending.current = { signature, requestId: newRequestId() };
    return pending.current.requestId;
  }

  async function handleCharge(draft: TrialClassDraft) {
    setReceipt(undefined);
    try {
      const charged = await chargeTrialClass({ ...draft, requestId: requestIdFor(draft) });
      pending.current = undefined;
      setReceipt(charged);
      reload();
      return undefined;
    } catch (error) {
      if (isDefinitiveRefusal(error)) pending.current = undefined;
      return describeTrialClassError(error);
    }
  }

  async function handleAnnul(trialClass: TrialClass, reason: string): Promise<boolean> {
    setAnnulError(undefined);
    try {
      await annulTrialClass(trialClass.id, reason);
      reload();
      return true;
    } catch (error) {
      setAnnulError(describeTrialClassError(error).message);
      return false;
    }
  }

  return (
    <div className="payments-view">
      {canCollect ? (
        <section className="card payments-section" aria-label="Cobrar clase de prueba">
          <h2 className="payments-section__title">Cobrar clase de prueba</h2>
          {receipt ? (
            <p className="members-page__notice" role="status">
              Clase de prueba cobrada. Comprobante N.º {receipt.receiptNumber}. <ReceiptPdfLink href={trialClassReceiptPdfUrl(receipt.id)} />
            </p>
          ) : null}
          {catalog.state.phase === 'loading' ? <p className="members-page__notice" role="status">Cargando disciplinas…</p> : null}
          {catalog.state.phase === 'error' ? (
            <div className="members-page__notice members-page__notice--error" role="alert">
              <p><strong>No se pudieron cargar las disciplinas.</strong> {catalog.state.message}</p>
              <button type="button" className="button button--secondary" onClick={catalog.retry}>Reintentar</button>
            </div>
          ) : null}
          {catalog.state.phase === 'ready' && chargeable.length === 0 ? (
            <p className="members-page__notice">Ninguna disciplina activa tiene precio de clase de prueba. Avise a la jefatura de secretaría.</p>
          ) : null}
          {chargeable.length > 0 ? <TrialClassForm disciplines={chargeable} prefill={prefill} onCharge={handleCharge} /> : null}
        </section>
      ) : null}
      <TrialClassHistory state={state} disciplines={disciplines} canAnnul={canAnnul} annulError={annulError} onFilter={setFilters} onRetry={reload} onAnnul={handleAnnul} />
    </div>
  );
}
