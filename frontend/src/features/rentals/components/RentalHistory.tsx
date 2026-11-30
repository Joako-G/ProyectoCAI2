import { useState, type FormEvent } from 'react';
import { formatIsoDate } from '../../members/utils/member-format';
import { methodLabel } from '../../payments/utils/payment-format';
import { ReceiptPdfLink } from '../../payments/components/ReceiptPdfLink';
import { formatPeriod, formatPesos } from '../../pricing/utils/pricing-format';
import { useRentalCatalog } from '../hooks/useRentalCatalog';
import { useRentalCharges } from '../hooks/useRentalCharges';
import { annulRentalCharge, rentalReceiptPdfUrl } from '../services/rentals-api';
import type { RentalCharge, RentalChargeFilters } from '../types/rental';
import { describeRentalError } from '../utils/rental-format';

const NO_FILTERS: RentalChargeFilters = { tenantId: '', spaceId: '', period: '' };

function transferDetails(charge: RentalCharge): string {
  return [
    charge.transferReference ? `Referencia: ${charge.transferReference}` : '',
    charge.transferDate ? `Transferido el ${formatIsoDate(charge.transferDate)}` : '',
  ].filter(Boolean).join(' · ');
}

/** The rentals charged, newest first, filtered by tenant, space and month, with the annulment for those allowed. */
export function RentalHistory({ canAnnul }: { canAnnul: boolean }) {
  const catalog = useRentalCatalog();
  const tenants = catalog.state.phase === 'ready' ? catalog.state.tenants : [];
  const spaces = catalog.state.phase === 'ready' ? catalog.state.spaces : [];
  const [applied, setApplied] = useState<RentalChargeFilters>(NO_FILTERS);
  const [draft, setDraft] = useState<RentalChargeFilters>(NO_FILTERS);
  const { state, reload } = useRentalCharges(applied);
  const [annulling, setAnnulling] = useState<string>();
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string>();
  const [annulError, setAnnulError] = useState<string>();
  const [busy, setBusy] = useState(false);

  function handleFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApplied(draft);
  }

  function handleClear() {
    setDraft(NO_FILTERS);
    setApplied(NO_FILTERS);
  }

  function open(id: string) {
    setAnnulling(id);
    setReason('');
    setReasonError(undefined);
    setAnnulError(undefined);
  }

  async function handleAnnul(event: FormEvent<HTMLFormElement>, charge: RentalCharge) {
    event.preventDefault();
    if (busy) return;
    if (reason.trim() === '') {
      setReasonError('Indique el motivo de la anulación.');
      return;
    }
    setReasonError(undefined);
    setAnnulError(undefined);
    setBusy(true);
    try {
      await annulRentalCharge(charge.id, reason.trim());
      setAnnulling(undefined);
      reload();
    } catch (error) {
      setAnnulError(describeRentalError(error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card payments-section" aria-label="Historial de alquileres">
      <h2 className="payments-section__title">Historial de alquileres</h2>
      <form className="members-toolbar__search" onSubmit={handleFilter}>
        <label className="members-toolbar__search-field">
          <span className="members-toolbar__search-label table-head">Filtrar por inquilino</span>
          <select value={draft.tenantId} onChange={(event) => setDraft({ ...draft, tenantId: event.target.value })}>
            <option value="">Todos</option>
            {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
          </select>
        </label>
        <label className="members-toolbar__search-field">
          <span className="members-toolbar__search-label table-head">Filtrar por espacio</span>
          <select value={draft.spaceId} onChange={(event) => setDraft({ ...draft, spaceId: event.target.value })}>
            <option value="">Todos</option>
            {spaces.map((space) => <option key={space.id} value={space.id}>{space.name}</option>)}
          </select>
        </label>
        <label className="members-toolbar__search-field">
          <span className="members-toolbar__search-label table-head">Filtrar por mes</span>
          <input type="month" value={draft.period} onChange={(event) => setDraft({ ...draft, period: event.target.value })} />
        </label>
        <button type="submit" className="button button--secondary">Filtrar</button>
        <button type="button" className="button button--secondary" onClick={handleClear}>Limpiar</button>
      </form>
      {annulError ? <p className="form-alert" role="alert">{annulError}</p> : null}
      {state.phase === 'loading' ? <p className="members-page__notice" role="status">Cargando alquileres…</p> : null}
      {state.phase === 'error' ? (
        <div className="members-page__notice members-page__notice--error" role="alert">
          <p><strong>No se pudo cargar el historial.</strong> {state.message}</p>
          <button type="button" className="button button--secondary" onClick={reload}>Reintentar</button>
        </div>
      ) : null}
      {state.phase === 'ready' && state.charges.length === 0 ? <p className="members-page__notice">Todavía no hay alquileres registrados.</p> : null}
      {state.phase === 'ready' && state.charges.length > 0 ? (
        <div className="desk-card__scroll">
          <table className="members-table members-table--stack">
            <caption className="visually-hidden">Alquileres</caption>
            <thead>
              <tr className="table-head">
                <th scope="col">N.º recibo</th>
                <th scope="col">Fecha</th>
                <th scope="col">Inquilino</th>
                <th scope="col">Espacio</th>
                <th scope="col">Mes</th>
                <th scope="col">Importe</th>
                <th scope="col">Medio</th>
                <th scope="col">Estado</th>
                <th scope="col">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {state.charges.map((charge) => (
                <tr key={charge.id}>
                  <td className="members-table__mono" data-label="N.º recibo">{charge.receiptNumber}</td>
                  <td className="members-table__mono" data-label="Fecha">{formatIsoDate(charge.date)}</td>
                  <td data-label="Inquilino">{charge.tenantName}</td>
                  <td data-label="Espacio">{charge.spaceName}</td>
                  <td className="members-table__mono" data-label="Mes">{formatPeriod(charge.period)}</td>
                  <td data-label="Importe">{formatPesos(charge.amount)}</td>
                  <td data-label="Medio">
                    {methodLabel(charge.method)}
                    {transferDetails(charge) ? <p className="payments-meta">{transferDetails(charge)}</p> : null}
                  </td>
                  <td data-label="Estado">{charge.annulment ? 'Anulado' : 'Vigente'}</td>
                  <td>
                    <ReceiptPdfLink href={rentalReceiptPdfUrl(charge.id)} />
                    {charge.annulment ? <p className="payments-meta">Motivo: {charge.annulment.reason}</p> : null}
                    {canAnnul && !charge.annulment ? (
                      <button type="button" className="button button--secondary" aria-label={`Anular alquiler ${charge.receiptNumber}`} onClick={() => open(charge.id)}>
                        Anular
                      </button>
                    ) : null}
                    {canAnnul && !charge.annulment && annulling === charge.id ? (
                      <form className="member-form" noValidate onSubmit={(event) => handleAnnul(event, charge)}>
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
