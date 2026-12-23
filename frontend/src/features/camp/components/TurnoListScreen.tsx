import { useCallback, useEffect, useState } from 'react';
import { formatIsoDate } from '../../members/utils/member-format';
import { ReportFrame } from '../../reports/components/ReportFrame';
import { ReportLetterhead } from '../../reports/components/ReportLetterhead';
import { setPrintStamp } from '../../reports/utils/print-stamp';
import { useRead } from '../hooks/useRead';
import { fetchCampEnrollments } from '../services/camp-enrollment-api';
import type { CampTurno } from '../types/enrollment';
import { TURNO_LABEL } from '../utils/camp-labels';
import { childPhones, enrolledCountLabel, turnoListTitle } from '../utils/turno-list';
import { ReadNotice } from './ReadNotice';

interface TurnoListScreenProps {
  initialTurno: CampTurno;
  /** The club's date. */
  today: string;
  issuedBy?: string;
  onBack: () => void;
}

/**
 * The paper list of one turno on one day: the children and who may pick them up, to sign on paper. It carries no
 * medical data. Prints (or saves as PDF) through the browser, like the padron.
 */
export function TurnoListScreen({ initialTurno, today, issuedBy, onBack }: TurnoListScreenProps) {
  const [turno, setTurno] = useState(initialTurno);
  const [date, setDate] = useState(today);

  // Also fires for Ctrl+P, so the page footer always carries the moment of printing.
  useEffect(() => {
    const stamp = () => setPrintStamp();
    window.addEventListener('beforeprint', stamp);
    return () => window.removeEventListener('beforeprint', stamp);
  }, []);

  return (
    <section className="card members-page report-page" aria-label="Listado por turno">
      <div className="report-controls card">
        <div className="member-form__actions">
          <button type="button" className="button button--secondary" onClick={onBack}>Volver a inscriptos</button>
        </div>
        <form className="report-filters" onSubmit={(event) => event.preventDefault()}>
          <div className="form-field">
            <label htmlFor="camp-list-turno" className="form-field__label">Turno</label>
            <select id="camp-list-turno" value={turno} onChange={(event) => setTurno(event.target.value as CampTurno)}>
              {Object.entries(TURNO_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="camp-list-date" className="form-field__label">Fecha</label>
            <input id="camp-list-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </div>
        </form>
      </div>
      {/* Without a date the server would answer every enrollment, so nothing is asked. */}
      {date === '' ? (
        <p className="members-page__notice">Elija una fecha para armar el listado.</p>
      ) : (
        <TurnoSheet turno={turno} date={date} issuedBy={issuedBy} />
      )}
    </section>
  );
}

function TurnoSheet({ turno, date, issuedBy }: { turno: CampTurno; date: string; issuedBy?: string }) {
  // The turno and date travel with their rows, so the header never titles another list.
  const read = useCallback(
    async (signal: AbortSignal) => ({
      turno,
      date,
      rows: await fetchCampEnrollments({ turno, modality: '', date, dni: '' }, signal),
    }),
    [turno, date],
  );
  const { state, reload } = useRead(read);

  if (state.phase !== 'ready') {
    return <ReadNotice state={state} loading="Cargando el listado…" failed="No se pudo cargar el listado." onRetry={reload} />;
  }
  const { rows } = state.data;
  if (rows.length === 0) return <p className="members-page__notice">No hay inscriptos en ese turno para esa fecha.</p>;

  return (
    <>
      <div className="report-actions">
        <button type="button" className="button button--secondary" onClick={() => window.print()}>Imprimir o guardar como PDF</button>
        <p className="report-actions__hint">En el diálogo de impresión elija Márgenes: Predeterminado, para que el listado lleve el número de página.</p>
      </div>
      <section className="report-sheet" aria-label="Hoja del listado">
        <ReportFrame header={<ReportLetterhead issuedBy={issuedBy} issuedAt={new Date()} />}>
          <div className="report-head">
            <h2 className="report-title">{turnoListTitle(state.data.turno)}</h2>
            <p className="report-result__range" role="status">{formatIsoDate(state.data.date)} · {enrolledCountLabel(rows.length)}</p>
            <p className="report-result__range">Retiran los padres o las personas autorizadas de esta lista.</p>
          </div>
          <table className="members-table members-table--stack report-table camp-list-table">
            <caption className="visually-hidden">Listado del turno</caption>
            <thead>
              <tr className="table-head">
                <th scope="col">Apellido y nombre</th><th scope="col">DNI</th><th scope="col">Teléfonos</th>
                <th scope="col">Personas autorizadas a retirar</th><th scope="col">Firma</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((child) => (
                <tr key={child.id}>
                  <td data-label="Apellido y nombre">{child.lastName}, {child.firstName}</td>
                  <td className="members-table__mono" data-label="DNI">{child.dni}</td>
                  <td data-label="Teléfonos">
                    <ul className="camp-list-table__lines">
                      {childPhones(child).map((phone) => <li key={phone}>{phone}</li>)}
                    </ul>
                  </td>
                  <td data-label="Personas autorizadas a retirar">
                    {child.pickupPersons.length === 0 ? 'Solo los padres' : (
                      <ul className="camp-list-table__lines">
                        {child.pickupPersons.map((person) => <li key={person.dni}>{`${person.fullName} · DNI ${person.dni} · ${person.relationship}`}</li>)}
                      </ul>
                    )}
                  </td>
                  <td className="camp-list-table__signature" data-label="Firma" />
                </tr>
              ))}
            </tbody>
          </table>
        </ReportFrame>
      </section>
    </>
  );
}
