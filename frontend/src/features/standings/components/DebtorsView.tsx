import { useState } from 'react';
import { DeskCard } from '../../../components/desk/DeskCard';
import { DeskStat } from '../../../components/desk/DeskStat';
import { Pagination } from '../../../components/Pagination';
import { usePagination } from '../../../hooks/usePagination';
import { formatIsoDate } from '../../members/utils/member-format';
import { formatPesos } from '../../pricing/utils/pricing-format';
import { useDebtors } from '../hooks/useDebtors';
import type { DebtorRow } from '../types/standing';
import { LOAD_ERROR_MESSAGE, noLinkLabel, standingLabel, updatedLabel } from '../utils/standing-format';
import { StandingHistoryDialog } from './StandingHistoryDialog';

/**
 * Container of Morosos (RF-26): the debtors and deregistered members as the daily check stored them, with the amount owed
 * today and the WhatsApp link of the debt notice. The head secretary can run the check now.
 */
export function DebtorsView({ canRefresh }: { canRefresh: boolean }) {
  const { state, refresh, reload, refreshNow } = useDebtors();
  const [historyOf, setHistoryOf] = useState<DebtorRow | null>(null);
  const pager = usePagination(state.phase === 'ready' ? state.list.rows : []);

  if (state.phase === 'loading') {
    return <section className="card members-page" aria-label="Morosos"><p className="members-page__notice" role="status">Cargando los morosos…</p></section>;
  }
  if (state.phase === 'error') {
    return (
      <section className="card members-page" aria-label="Morosos">
        <div className="members-page__notice members-page__notice--error" role="alert">
          <p><strong>{LOAD_ERROR_MESSAGE}</strong> {state.message}</p>
          <button type="button" className="button button--secondary" onClick={reload}>Reintentar</button>
        </div>
      </section>
    );
  }

  const { evaluatedAt, rows } = state.list;
  const running = refresh.phase === 'running';
  return (
    <div className="desk" role="region" aria-label="Morosos">
      <DeskCard label="Cuentas" title="Socios morosos" ariaLabel="Socios morosos y dados de baja">
        <p className="desk-note">
          La lista se actualiza sola una vez por día. El total se calcula con la fecha de hoy y puede cambiar según la fecha de pago.
        </p>
        <div className="desk-actions">
          <p className="desk-note" role="status">{updatedLabel(evaluatedAt)}</p>
          {canRefresh ? (
            <button type="button" className="button button--secondary" disabled={running} onClick={() => void refreshNow()}>
              {running ? 'Actualizando…' : 'Actualizar ahora'}
            </button>
          ) : null}
        </div>
        {refresh.phase === 'error' ? <p className="form-alert" role="alert">{refresh.message}</p> : null}
        {rows.length === 0 ? (
          <p className="members-page__notice">No hay socios morosos.</p>
        ) : (
          <>
            <div className="desk-stats">
              <DeskStat label="Socios" value={String(rows.length)} />
              <DeskStat label="Deuda total" value={formatPesos(rows.reduce((sum, row) => sum + row.totalOwed, 0))} primary />
            </div>
            <div className="desk-card__scroll">
              <table className="members-table members-table--stack">
                <caption className="visually-hidden">Socios morosos</caption>
                <thead>
                  <tr className="table-head">
                    <th scope="col">N.º de socio</th><th scope="col">Socio</th><th scope="col">Estado</th><th scope="col">Moroso desde</th>
                    <th scope="col">Meses vencidos</th><th scope="col">Total adeudado</th><th scope="col">Último pago</th><th scope="col">WhatsApp</th>
                    <th scope="col"><span className="visually-hidden">Historial</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pager.pageItems.map((row) => (
                    <tr key={row.memberId}>
                      <td className="members-table__mono" data-label="N.º de socio">{row.memberNumber}</td>
                      <td data-label="Socio">{row.name}</td>
                      <td data-label="Estado">{standingLabel(row.standing)}</td>
                      <td data-label="Moroso desde">{formatIsoDate(row.since)}</td>
                      <td data-label="Meses vencidos">{row.dueMonths}</td>
                      <td className="members-table__mono" data-label="Total adeudado">{formatPesos(row.totalOwed)}</td>
                      <td data-label="Último pago">{row.lastPayment ? formatIsoDate(row.lastPayment) : '—'}</td>
                      <td data-label="WhatsApp">
                        {row.link ? (
                          <a className="button button--secondary notice-send" href={row.link} target="_blank" rel="noopener noreferrer" aria-label={`Enviar por WhatsApp a ${row.recipientName ?? row.name}`}>
                            Enviar por WhatsApp
                          </a>
                        ) : (
                          <span className="notice-issue">{noLinkLabel(row)}</span>
                        )}
                      </td>
                      <td>
                        <button type="button" className="button button--secondary" aria-label={`Historial de ${row.name}`} onClick={() => setHistoryOf(row)}>Historial</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={pager.page} pageCount={pager.pageCount} total={pager.total} onPageChange={pager.setPage} label="Paginación de morosos" />
          </>
        )}
      </DeskCard>
      {historyOf ? <StandingHistoryDialog memberId={historyOf.memberId} memberName={historyOf.name} onClose={() => setHistoryOf(null)} /> : null}
    </div>
  );
}
