import { Pagination } from '../../../components/Pagination';
import { usePagination } from '../../../hooks/usePagination';
import { DeskCard } from '../../../components/desk/DeskCard';
import { formatIsoDate } from '../../members/utils/member-format';
import { formatPesos } from '../../pricing/utils/pricing-format';
import { useArqueo } from '../hooks/useArqueo';
import { describeVariance, formatCloseTime } from '../utils/cashcount-format';
import { CloseDayForm } from './CloseDayForm';
import { ClosedDay } from './ClosedDay';
import { ExpectedTotals } from './ExpectedTotals';

/** Container of the cash count: today's expected totals, the close of the day and every close, today's included. */
export function ArqueoView() {
  const { state, closing, alreadyClosed, reload, close } = useArqueo();
  const history = state.phase === 'loading' || state.phase === 'error' ? [] : state.history;
  const pager = usePagination(history);

  if (state.phase === 'loading') {
    return <DeskCard label="Arqueo" ariaLabel="Arqueo"><p className="members-page__notice" role="status">Cargando el arqueo…</p></DeskCard>;
  }
  if (state.phase === 'error') {
    return (
      <DeskCard label="Arqueo" ariaLabel="Arqueo">
        <div className="members-page__notice members-page__notice--error" role="alert">
          <p><strong>No se pudo cargar el arqueo.</strong> {state.message}</p>
          <button type="button" className="button button--secondary" onClick={reload}>Reintentar</button>
        </div>
      </DeskCard>
    );
  }

  const { preview } = state;
  return (
    <div className="desk" role="region" aria-label="Arqueo">
      <div className="desk__grid">
        <DeskCard label={preview.closed ? 'Día cerrado' : 'Cierre del día'} title={`Arqueo del ${formatIsoDate(preview.businessDate)}`}>
          {preview.closed ? (
            <>
              {alreadyClosed ? <p className="members-page__notice" role="status">Otra persona ya cerró el día. Se muestra el cierre registrado.</p> : null}
              <ClosedDay close={preview.closed} />
            </>
          ) : (
            <CloseDayForm
              expectedCash={preview.expected.cash}
              saving={closing.phase === 'saving'}
              {...(closing.phase === 'error' ? { error: closing.message } : {})}
              onClose={(input) => void close(input)}
            />
          )}
        </DeskCard>
        <ExpectedTotals expected={preview.expected} />
      </div>

      {history.length > 0 ? (
        <DeskCard label="Historial de cierres">
          <div className="desk-card__scroll">
            <table className="members-table members-table--stack">
              <caption className="visually-hidden">Historial de cierres</caption>
              <thead>
                <tr className="table-head">
                  <th scope="col">Fecha</th><th scope="col">Hora</th><th scope="col">Efectivo esperado</th><th scope="col">Efectivo contado</th>
                  <th scope="col">Diferencia</th><th scope="col">Motivo</th>
                </tr>
              </thead>
              <tbody>
                {pager.pageItems.map((entry) => (
                  <tr key={entry.id}>
                    <td className="members-table__mono" data-label="Fecha">{formatIsoDate(entry.businessDate)}</td>
                    <td className="members-table__mono" data-label="Hora">{formatCloseTime(entry.closedAt)}</td>
                    <td className="members-table__mono" data-label="Efectivo esperado">{formatPesos(entry.expected.cash)}</td>
                    <td className="members-table__mono" data-label="Efectivo contado">{formatPesos(entry.countedCash)}</td>
                    <td data-label="Diferencia">{describeVariance(entry.variance)}</td>
                    <td data-label="Motivo">{entry.varianceNote ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={pager.page} pageCount={pager.pageCount} total={pager.total} onPageChange={pager.setPage} label="Paginación del historial de cierres" />
        </DeskCard>
      ) : null}
    </div>
  );
}
