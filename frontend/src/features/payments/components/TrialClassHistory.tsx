import { useState, type FormEvent } from 'react';
import { DNI_INPUT_MAX_LENGTH, dniChars } from '../../../utils/input-limits';
import type { Discipline } from '../../disciplines/types/discipline';
import { formatIsoDate } from '../../members/utils/member-format';
import { formatPesos } from '../../pricing/utils/pricing-format';
import type { TrialClassesState } from '../hooks/useTrialClasses';
import { trialClassReceiptPdfUrl } from '../services/trial-classes-api';
import type { TrialClass, TrialClassFilters } from '../types/trial-class';
import { methodLabel } from '../utils/payment-format';
import { DNI_FILTER_MESSAGE } from '../utils/trial-class-format';
import { ReceiptPdfLink } from './ReceiptPdfLink';

interface TrialClassHistoryProps {
  state: TrialClassesState;
  /** Every discipline, active or not: an old trial class may belong to one that is now inactive. */
  disciplines: Discipline[];
  /** Whether to offer Anular; only for holders of `payments:annul`. */
  canAnnul: boolean;
  /** Failure of the last annulment, owned by the container so it survives the history re-read. */
  annulError?: string;
  onFilter: (filters: TrialClassFilters) => void;
  onRetry: () => void;
  /** Resolves to whether the server confirmed the annulment; never rejects. */
  onAnnul: (trialClass: TrialClass, reason: string) => Promise<boolean>;
}

/** The trial classes charged, newest first, filtered by DNI and discipline, with the annulment for those allowed. */
export function TrialClassHistory({ state, disciplines, canAnnul, annulError, onFilter, onRetry, onAnnul }: TrialClassHistoryProps) {
  const [dni, setDni] = useState('');
  const [disciplineId, setDisciplineId] = useState('');
  const [dniError, setDniError] = useState<string>();
  const [annulling, setAnnulling] = useState<string>();
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string>();
  const [busy, setBusy] = useState(false);

  function handleFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The server refuses a DNI that is not 7 or 8 digits, so there is no point in asking.
    if (dni !== '' && (dni.length < 7 || dni.length > 8)) {
      setDniError(DNI_FILTER_MESSAGE);
      return;
    }
    setDniError(undefined);
    onFilter({ dni, disciplineId });
  }

  function handleClear() {
    setDni('');
    setDisciplineId('');
    setDniError(undefined);
    onFilter({ dni: '', disciplineId: '' });
  }

  function open(id: string) {
    setAnnulling(id);
    setReason('');
    setReasonError(undefined);
  }

  async function handleAnnul(event: FormEvent<HTMLFormElement>, trialClass: TrialClass) {
    event.preventDefault();
    if (busy) return;
    if (reason.trim() === '') {
      setReasonError('Indique el motivo de la anulación.');
      return;
    }
    setReasonError(undefined);
    setBusy(true);
    const annulled = await onAnnul(trialClass, reason.trim());
    setBusy(false);
    if (annulled) setAnnulling(undefined);
  }

  return (
    <section className="card payments-section" aria-label="Historial de clases de prueba">
      <h2 className="payments-section__title">Historial de clases de prueba</h2>
      <form className="members-toolbar__search" onSubmit={handleFilter}>
        <label className="members-toolbar__search-field">
          <span className="members-toolbar__search-label table-head">Filtrar por DNI</span>
          <input type="search" inputMode="numeric" autoComplete="off" maxLength={DNI_INPUT_MAX_LENGTH} value={dni} aria-invalid={dniError ? true : undefined} onChange={(event) => setDni(dniChars(event.target.value))} />
        </label>
        <label className="members-toolbar__search-field">
          <span className="members-toolbar__search-label table-head">Filtrar por disciplina</span>
          <select value={disciplineId} onChange={(event) => setDisciplineId(event.target.value)}>
            <option value="">Todas</option>
            {disciplines.map((discipline) => <option key={discipline.id} value={discipline.id}>{discipline.name}</option>)}
          </select>
        </label>
        <button type="submit" className="button button--secondary">Filtrar</button>
        <button type="button" className="button button--secondary" onClick={handleClear}>Limpiar</button>
      </form>
      {dniError ? <p className="form-field__error">{dniError}</p> : null}
      {annulError ? <p className="form-alert" role="alert">{annulError}</p> : null}
      {state.phase === 'loading' ? <p className="members-page__notice" role="status">Cargando clases de prueba…</p> : null}
      {state.phase === 'error' ? (
        <div className="members-page__notice members-page__notice--error" role="alert">
          <p><strong>No se pudo cargar el historial.</strong> {state.message}</p>
          <button type="button" className="button button--secondary" onClick={onRetry}>Reintentar</button>
        </div>
      ) : null}
      {state.phase === 'ready' && state.trialClasses.length === 0 ? <p className="members-page__notice">Todavía no hay clases de prueba registradas.</p> : null}
      {state.phase === 'ready' && state.trialClasses.length > 0 ? (
        <div className="desk-card__scroll">
          <table className="members-table members-table--stack">
            <caption className="visually-hidden">Clases de prueba</caption>
            <thead>
              <tr className="table-head">
                <th scope="col">N.º recibo</th>
                <th scope="col">Fecha</th>
                <th scope="col">Nombre</th>
                <th scope="col">DNI</th>
                <th scope="col">Disciplina</th>
                <th scope="col">Profesor</th>
                <th scope="col">Importe</th>
                <th scope="col">Medio</th>
                <th scope="col">Estado</th>
                <th scope="col">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {state.trialClasses.map((trialClass) => (
                <tr key={trialClass.id}>
                  <td className="members-table__mono" data-label="N.º recibo">{trialClass.receiptNumber}</td>
                  <td className="members-table__mono" data-label="Fecha">{formatIsoDate(trialClass.date)}</td>
                  <td data-label="Nombre">{trialClass.firstName} {trialClass.lastName}</td>
                  <td className="members-table__mono" data-label="DNI">{trialClass.dni}</td>
                  <td data-label="Disciplina">{trialClass.disciplineName}</td>
                  <td data-label="Profesor">{trialClass.teacherName}</td>
                  <td data-label="Importe">{formatPesos(trialClass.amount)}</td>
                  <td data-label="Medio">{methodLabel(trialClass.method)}</td>
                  <td data-label="Estado">{trialClass.annulment ? 'Anulada' : 'Vigente'}</td>
                  <td>
                    <ReceiptPdfLink href={trialClassReceiptPdfUrl(trialClass.id)} />
                    {trialClass.annulment ? <p className="payments-meta">Motivo: {trialClass.annulment.reason}</p> : null}
                    {canAnnul && !trialClass.annulment ? (
                      <button type="button" className="button button--secondary" aria-label={`Anular clase de prueba ${trialClass.receiptNumber}`} onClick={() => open(trialClass.id)}>
                        Anular
                      </button>
                    ) : null}
                    {canAnnul && !trialClass.annulment && annulling === trialClass.id ? (
                      <form className="member-form" noValidate onSubmit={(event) => handleAnnul(event, trialClass)}>
                        <label>
                          Motivo de la anulación
                          <textarea value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
                        </label>
                        {reasonError ? <p className="form-alert" role="alert">{reasonError}</p> : null}
                        <div className="member-form__actions">
                          <button type="submit" className="button button--primary" disabled={busy}>{busy ? 'Anulando…' : 'Confirmar anulación'}</button>
                          <button type="button" className="button button--secondary" disabled={busy} onClick={() => setAnnulling(undefined)}>Cancelar</button>
                        </div>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
