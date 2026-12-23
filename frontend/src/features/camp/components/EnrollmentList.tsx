import { useCallback, useState, type FormEvent } from 'react';
import { DNI_INPUT_MAX_LENGTH, dniChars } from '../../../utils/input-limits';
import { useRead } from '../hooks/useRead';
import { fetchCampCharges } from '../services/camp-charge-api';
import { fetchCampEnrollments } from '../services/camp-enrollment-api';
import type { CampEnrollmentFilters } from '../types/enrollment';
import { formatCampPeriod, MODALITY_LABEL, TURNO_LABEL } from '../utils/camp-labels';
import { ReadNotice } from './ReadNotice';

interface EnrollmentListProps {
  filters: CampEnrollmentFilters;
  /** The club's date, for "Activos hoy". */
  today: string;
  canManage: boolean;
  onFilter: (filters: CampEnrollmentFilters) => void;
  onNew: () => void;
  onPrint: () => void;
  onOpen: (id: string) => void;
}

/** The enrolled children with their filters. One request of the charges says who is charged. */
export function EnrollmentList({ filters, today, canManage, onFilter, onNew, onPrint, onOpen }: EnrollmentListProps) {
  const [dni, setDni] = useState(filters.dni);
  const { turno, modality, date, dni: appliedDni } = filters;
  const read = useCallback(
    async (signal: AbortSignal) => {
      const [enrollments, charges] = await Promise.all([
        fetchCampEnrollments({ turno, modality, date, dni: appliedDni }, signal),
        fetchCampCharges(undefined, signal),
      ]);
      const charged = new Set(charges.filter((charge) => !charge.annulment).map((charge) => charge.enrollmentId));
      return { enrollments, charged };
    },
    [turno, modality, date, appliedDni],
  );
  const { state, reload } = useRead(read);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onFilter({ ...filters, dni });
  }

  return (
    <section className="card payments-section" aria-label="Inscriptos">
      <h2 className="payments-section__title">Inscriptos</h2>
      <div className="member-form__actions">
        {canManage ? <button type="button" className="button button--primary" onClick={onNew}>Nueva inscripción</button> : null}
        <button type="button" className="button button--secondary" onClick={onPrint}>Imprimir listado</button>
      </div>
      <form className="members-toolbar__search camp-filters" onSubmit={handleSearch}>
        <label className="members-toolbar__search-field">
          <span className="members-toolbar__search-label table-head">Turno</span>
          <select value={turno} onChange={(event) => onFilter({ ...filters, turno: event.target.value as CampEnrollmentFilters['turno'] })}>
            <option value="">Todos</option>
            {Object.entries(TURNO_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="members-toolbar__search-field">
          <span className="members-toolbar__search-label table-head">Modalidad</span>
          <select value={modality} onChange={(event) => onFilter({ ...filters, modality: event.target.value as CampEnrollmentFilters['modality'] })}>
            <option value="">Todas</option>
            {Object.entries(MODALITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="payments-check">
          <input type="checkbox" checked={date !== ''} onChange={(event) => onFilter({ ...filters, date: event.target.checked ? today : '' })} />
          Activos hoy
        </label>
        <label className="members-toolbar__search-field">
          <span className="members-toolbar__search-label table-head">Buscar por DNI</span>
          <input type="search" inputMode="numeric" autoComplete="off" maxLength={DNI_INPUT_MAX_LENGTH} value={dni} onChange={(event) => setDni(dniChars(event.target.value))} />
        </label>
        <button type="submit" className="button button--secondary">Buscar</button>
      </form>
      {state.phase !== 'ready' ? (
        <ReadNotice state={state} loading="Cargando inscripciones…" failed="No se pudieron cargar las inscripciones." onRetry={reload} />
      ) : state.data.enrollments.length === 0 ? (
        <p className="members-page__notice">No hay inscripciones para mostrar.</p>
      ) : (
        <div className="desk-card__scroll">
          <table className="members-table members-table--stack">
            <caption className="visually-hidden">Inscriptos a la colonia</caption>
            <thead>
              <tr className="table-head">
                <th scope="col">Nombre</th>
                <th scope="col">DNI</th>
                <th scope="col">Turno</th>
                <th scope="col">Modalidad</th>
                <th scope="col">Desde–hasta</th>
                <th scope="col">Socio</th>
                <th scope="col">Cobrado</th>
              </tr>
            </thead>
            <tbody>
              {state.data.enrollments.map((enrollment) => (
                <tr key={enrollment.id}>
                  <td data-label="Nombre">
                    <button type="button" className="members-table__name members-table__name-button" onClick={() => onOpen(enrollment.id)}>
                      {enrollment.firstName} {enrollment.lastName}
                    </button>
                  </td>
                  <td className="members-table__mono" data-label="DNI">{enrollment.dni}</td>
                  <td data-label="Turno">{TURNO_LABEL[enrollment.turno]}</td>
                  <td data-label="Modalidad">{MODALITY_LABEL[enrollment.modality]}</td>
                  <td className="members-table__mono" data-label="Desde–hasta">{formatCampPeriod(enrollment)}</td>
                  <td data-label="Socio" data-testid="member">{enrollment.memberId ? 'Sí' : 'No'}</td>
                  <td data-label="Cobrado" data-testid="charged">{state.data.charged.has(enrollment.id) ? 'Sí' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
