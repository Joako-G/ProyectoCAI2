import { useEffect, useState } from 'react';
import { formatIsoDate } from '../../members/utils/member-format';
import { ReportFrame } from '../../reports/components/ReportFrame';
import { ReportLetterhead } from '../../reports/components/ReportLetterhead';
import { setPrintStamp } from '../../reports/utils/print-stamp';
import { usePadron } from '../hooks/usePadron';
import type { PadronStatusFilter } from '../types/padron';
import { DEFAULT_MIN_MONTHS, STATUS_OPTIONS, countLabel, statusLabel, tenureLabel } from '../utils/padron-format';

const SEARCH_DELAY_MS = 300;

/**
 * Container of the padron: the club's members with at least the chosen months of tenure, active members only when
 * they are up to date, with a Firma column to sign on paper. Prints (or saves as PDF) through the browser.
 */
export function PadronView({ issuedBy }: { issuedBy?: string } = {}) {
  const [status, setStatus] = useState<PadronStatusFilter>('active');
  const [monthsText, setMonthsText] = useState(String(DEFAULT_MIN_MONTHS));
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  // A blank or invalid minimum keeps the last valid one instead of asking the server for it.
  const [minMonths, setMinMonths] = useState(DEFAULT_MIN_MONTHS);
  const { state, reload } = usePadron({ status, minMonths, search });

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchText.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  // Also fires for Ctrl+P, so the page footer always carries the moment of printing.
  useEffect(() => {
    const stamp = () => setPrintStamp();
    window.addEventListener('beforeprint', stamp);
    return () => window.removeEventListener('beforeprint', stamp);
  }, []);

  function changeMonths(value: string) {
    setMonthsText(value);
    if (/^\d{1,4}$/.test(value)) setMinMonths(Number(value));
  }

  return (
    <section className="card members-page report-page" aria-label="Padrón">
      <div className="report-controls card">
        <form className="report-filters" onSubmit={(event) => event.preventDefault()}>
          <div className="form-field">
            <label htmlFor="padron-status" className="form-field__label">Mostrar</label>
            <select id="padron-status" value={status} onChange={(event) => setStatus(event.target.value as PadronStatusFilter)}>
              {STATUS_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="padron-months" className="form-field__label">Antigüedad mínima (meses)</label>
            <input id="padron-months" type="number" min={0} max={1200} step={1} inputMode="numeric" value={monthsText} onChange={(event) => changeMonths(event.target.value)} />
          </div>
          <div className="form-field">
            <label htmlFor="padron-search" className="form-field__label">Buscar</label>
            <input id="padron-search" type="search" placeholder="N.º de socio, DNI o nombre" value={searchText} onChange={(event) => setSearchText(event.target.value)} />
          </div>
        </form>
        <p className="report-actions__hint">
          Los socios activos se listan solo si están al día con la cuota. Los dados de baja no necesitan estarlo.
        </p>
      </div>

      {state.phase === 'loading' ? <p className="members-page__notice" role="status">Cargando el padrón…</p> : null}

      {state.phase === 'error' ? (
        <div className="members-page__notice members-page__notice--error" role="alert">
          <p><strong>No se pudo cargar el padrón.</strong> {state.message}</p>
          <button type="button" className="button button--secondary" onClick={reload}>Reintentar</button>
        </div>
      ) : null}

      {state.phase === 'ready' && state.rows.length === 0 ? (
        <p className="members-page__notice">Ningún socio cumple las condiciones elegidas.</p>
      ) : null}

      {state.phase === 'ready' && state.rows.length > 0 ? (
        <>
          <div className="report-actions">
            <button type="button" className="button button--secondary" onClick={() => window.print()}>Imprimir o guardar como PDF</button>
            <p className="report-actions__hint">En el diálogo de impresión elija Márgenes: Predeterminado, para que el padrón lleve el número de página.</p>
          </div>
          <section className="report-sheet" aria-label="Hoja del padrón">
            <ReportFrame header={<ReportLetterhead issuedBy={issuedBy} issuedAt={new Date()} />}>
              <div className="report-head">
                <h2 className="report-title">Padrón de socios</h2>
                <p className="report-result__range" role="status">{countLabel(state.rows.length)}</p>
              </div>
              <table className="members-table members-table--stack report-table padron-table">
                <caption className="visually-hidden">Padrón de socios</caption>
                <thead>
                  <tr className="table-head">
                    <th scope="col">N.º de socio</th><th scope="col">Apellido y nombre</th><th scope="col">DNI</th><th scope="col">Disciplinas</th>
                    <th scope="col">Socio desde</th><th scope="col">Antigüedad</th><th scope="col">Estado</th><th scope="col">Firma</th>
                  </tr>
                </thead>
                <tbody>
                  {state.rows.map((row) => (
                    <tr key={row.memberId}>
                      <td className="members-table__mono" data-label="N.º de socio">{row.memberNumber}</td>
                      <td data-label="Apellido y nombre">{row.lastName}, {row.firstName}</td>
                      <td className="members-table__mono" data-label="DNI">{row.dni}</td>
                      <td data-label="Disciplinas">{row.disciplines.join(', ')}</td>
                      <td data-label="Socio desde">{formatIsoDate(row.memberSince)}</td>
                      <td data-label="Antigüedad">{tenureLabel(row.tenureMonths)}</td>
                      <td data-label="Estado">{statusLabel(row)}</td>
                      <td className="padron-table__signature" data-label="Firma" />
                    </tr>
                  ))}
                </tbody>
              </table>
            </ReportFrame>
          </section>
        </>
      ) : null}
    </section>
  );
}
