import { DeskCard } from '../../../components/desk/DeskCard';
import { DeskStat } from '../../../components/desk/DeskStat';
import { Pagination } from '../../../components/Pagination';
import { usePagination } from '../../../hooks/usePagination';
import { formatIsoDate } from '../../members/utils/member-format';
import { formatPesos } from '../../pricing/utils/pricing-format';
import { useDueSoonNotices } from '../hooks/useNoticeList';
import { closedWindowMessage, dayAndMonth, recipientLabel } from '../utils/notice-format';
import { NoticeLink } from './NoticeLink';

/** Container of the due-soon notices (RF-21): who still owes only the current month, in the last days before it falls due. */
export function DueSoonPanel() {
  const { state, reload } = useDueSoonNotices();
  const pager = usePagination(state.phase === 'ready' ? state.list.rows : []);

  if (state.phase === 'loading') {
    return <section className="card members-page" aria-label="Avisos"><p className="members-page__notice" role="status">Cargando los avisos…</p></section>;
  }
  if (state.phase === 'error') {
    return (
      <section className="card members-page" aria-label="Avisos">
        <div className="members-page__notice members-page__notice--error" role="alert">
          <p><strong>No se pudieron cargar los avisos.</strong> {state.message}</p>
          <button type="button" className="button button--secondary" onClick={reload}>Reintentar</button>
        </div>
      </section>
    );
  }

  const { dueDate, open, rows } = state.list;
  const total = rows.reduce((sum, notice) => sum + notice.total, 0);
  return (
    <div className="desk" role="region" aria-label="Avisos">
      <DeskCard label="Próximo vencimiento" title={`Avisos de próximo vencimiento: vence el ${formatIsoDate(dueDate)}`} ariaLabel="Socios con el mes por vencer">
        <p className="desk-note">
          Solo figuran quienes deben el mes en curso y nada anterior. Quienes deben meses anteriores están en Con deuda. Cada aviso se envía a mano desde WhatsApp.
        </p>
        {!open ? (
          <p className="members-page__notice">{closedWindowMessage(state.list)}</p>
        ) : rows.length === 0 ? (
          <p className="members-page__notice">No hay socios pendientes de pago este mes.</p>
        ) : (
          <>
            <div className="desk-stats">
              <DeskStat label="Socios pendientes" value={String(rows.length)} />
              <DeskStat label={`Total a cobrar hasta el ${dayAndMonth(dueDate)}`} value={formatPesos(total)} primary />
            </div>
            <div className="desk-card__scroll">
              <table className="members-table members-table--stack">
                <caption className="visually-hidden">Socios con el mes por vencer</caption>
                <thead>
                  <tr className="table-head">
                    <th scope="col">N° de socio</th><th scope="col">Socio</th><th scope="col">Total</th><th scope="col">Destinatario</th><th scope="col">Aviso</th>
                  </tr>
                </thead>
                <tbody>
                  {pager.pageItems.map((notice) => (
                    <tr key={notice.memberId}>
                      <td className="members-table__mono" data-label="N° de socio">{notice.memberNumber}</td>
                      <td data-label="Socio">{notice.name}</td>
                      <td className="members-table__mono" data-label="Total">{formatPesos(notice.total)}</td>
                      <td data-label="Destinatario">{recipientLabel(notice)}</td>
                      <td><NoticeLink notice={notice} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={pager.page} pageCount={pager.pageCount} total={pager.total} onPageChange={pager.setPage} label="Paginación de próximos a vencer" />
          </>
        )}
      </DeskCard>
    </div>
  );
}
