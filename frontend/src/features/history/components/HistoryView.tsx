import { useState } from 'react';
import { useRemote } from '../hooks/useRemote';
import { fetchHistoryMonth, fetchHistoryMonths, searchHistory } from '../services/history-api';
import { describeLoadError, describeSearchError } from '../utils/history-format';
import { HistoryMonthTable } from './HistoryMonthTable';
import { HistorySearchResults } from './HistorySearchResults';

const MIN_SEARCH_LENGTH = 2;

function ErrorNotice({ title, message, onRetry }: { title: string; message: string; onRetry: () => void }) {
  return (
    <div className="members-page__notice members-page__notice--error" role="alert">
      <p><strong>{title}</strong> {message}</p>
      <button type="button" className="button button--secondary" onClick={onRetry}>Reintentar</button>
    </div>
  );
}

/**
 * Container of the historical income lookup (RF-28): the club's income workbook, month by month, as the Excel has it.
 * Read-only. A search by name, DNI or receipt number looks in every month.
 */
export function HistoryView() {
  const [chosen, setChosen] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [submitted, setSubmitted] = useState<string | null>(null);

  const months = useRemote(fetchHistoryMonths, 'months', describeLoadError);
  const list = months.state.phase === 'ready' ? months.state.data : [];
  // Until a tab is chosen, the first month in workbook order is open.
  const period = list.find((month) => month.period === chosen)?.period ?? list[0]?.period ?? null;
  const month = useRemote(period ? (signal) => fetchHistoryMonth(period, signal) : null, period ?? '', describeLoadError);
  const found = useRemote(submitted ? (signal) => searchHistory(submitted, signal) : null, submitted ?? '', describeSearchError);

  const query = text.trim();
  const openMonth = (next: string) => {
    setChosen(next);
    setSubmitted(null);
  };

  return (
    <section className="history" aria-label="Histórico">
      <p className="history__intro">
        Recibos de ingresos del año anterior, mes por mes y tal como están en el Excel del club: mismas columnas y mismos importes. Solo se pueden consultar.
      </p>

      {months.state.phase === 'loading' ? <div className="card history__card"><p className="members-page__notice" role="status">Cargando el histórico…</p></div> : null}
      {months.state.phase === 'error' ? (
        <div className="card history__card"><ErrorNotice title="No se pudo cargar el histórico." message={months.state.message} onRetry={months.reload} /></div>
      ) : null}
      {months.state.phase === 'ready' && list.length === 0 ? (
        <div className="card history__card"><p className="members-page__notice">Todavía no hay datos históricos importados.</p></div>
      ) : null}

      {list.length > 0 ? (
        <>
          <form className="card history__card history__search" role="search" onSubmit={(event) => {
            event.preventDefault();
            if (query.length >= MIN_SEARCH_LENGTH) setSubmitted(query);
          }}>
            <div className="desk-field">
              <label htmlFor="history-search" className="desk-field__label">Nombre, DNI o N° de recibo</label>
              <input id="history-search" className="desk-input desk-input--text" type="search" value={text} onChange={(event) => setText(event.target.value)} />
            </div>
            <button type="submit" className="button" disabled={query.length < MIN_SEARCH_LENGTH}>Buscar</button>
            {submitted ? (
              <button type="button" className="button button--secondary" onClick={() => { setSubmitted(null); setText(''); }}>Limpiar búsqueda</button>
            ) : null}
          </form>

          <div className="history__tabs" role="tablist" aria-label="Meses">
            {list.map((item) => (
              <button
                key={item.period} type="button" role="tab" id={`history-tab-${item.period}`} className="history__tab"
                aria-selected={item.period === period && !submitted} aria-controls="history-panel" title={`${item.period.slice(5)}/${item.period.slice(0, 4)}`}
                onClick={() => openMonth(item.period)}
              >{item.sheetName}</button>
            ))}
          </div>

          <div className="card history__card" id="history-panel" role="tabpanel" aria-label={submitted ? 'Resultados de la búsqueda' : `Recibos de ${list.find((item) => item.period === period)?.sheetName ?? ''}`}>
            {submitted ? (
              <>
                {found.state.phase === 'loading' ? <p className="members-page__notice" role="status">Buscando…</p> : null}
                {found.state.phase === 'error' ? <ErrorNotice title="No se pudo hacer la búsqueda." message={found.state.message} onRetry={found.reload} /> : null}
                {found.state.phase === 'ready' ? <HistorySearchResults query={submitted} result={found.state.data} onOpenMonth={openMonth} /> : null}
              </>
            ) : (
              <>
                {month.state.phase === 'loading' ? <p className="members-page__notice" role="status">Cargando el mes…</p> : null}
                {month.state.phase === 'error' ? <ErrorNotice title="No se pudo cargar el mes." message={month.state.message} onRetry={month.reload} /> : null}
                {month.state.phase === 'ready' && month.state.data.rows.length === 0 ? <p className="members-page__notice">Este mes no tiene recibos importados.</p> : null}
                {month.state.phase === 'ready' && month.state.data.rows.length > 0 ? (
                  <>
                    <HistoryMonthTable {...month.state.data} />
                    <p className="history__source">
                      Fuente: {month.state.data.month.sourceFile}, importado el {new Date(month.state.data.month.importedAt).toLocaleDateString('es-AR')}.
                    </p>
                  </>
                ) : null}
              </>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
