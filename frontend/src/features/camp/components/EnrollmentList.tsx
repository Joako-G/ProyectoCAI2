import { useCallback } from 'react';
import { formatIsoDate } from '../../members/utils/member-format';
import { useRead } from '../hooks/useRead';
import { fetchCampCharges } from '../services/camp-charge-api';
import { fetchCampEnrollments } from '../services/camp-enrollment-api';
import type { CampSeason } from '../types/camp';
import { MODALITY_LABEL } from '../utils/camp-labels';
import { countCampList, filterCampList, NO_LIST_FILTERS, seasonMark, type CampListData, type CampListFilters } from '../utils/camp-list';
import { CampBoard } from './CampBoard';
import { EnrollmentTable } from './EnrollmentTable';
import { ReadNotice } from './ReadNotice';

interface EnrollmentListProps {
  filters: CampListFilters;
  /** The club's date. */
  today: string;
  season?: CampSeason;
  canManage: boolean;
  onFilter: (filters: CampListFilters) => void;
  onNew: () => void;
  onPrint: () => void;
  onOpen: (id: string) => void;
}

const MODALITY_OPTIONS = [{ value: '', label: 'Todas' }, ...Object.entries(MODALITY_LABEL).map(([value, label]) => ({ value, label }))];

/** One request of the enrollments and one of the charges, which say who is charged. */
async function readList(signal: AbortSignal): Promise<CampListData> {
  const [enrollments, charges] = await Promise.all([
    fetchCampEnrollments({ turno: '', modality: '', date: '', dni: '' }, signal),
    fetchCampCharges(undefined, signal),
  ]);
  return { enrollments, charged: new Set(charges.filter((charge) => !charge.annulment).map((charge) => charge.enrollmentId)) };
}

/** Container of the enrolled children: the figures, the filters and the table. A season is small, so it filters here. */
export function EnrollmentList({ filters, today, season, canManage, onFilter, onNew, onPrint, onOpen }: EnrollmentListProps) {
  const { state, reload } = useRead(useCallback(readList, []));

  function body() {
    if (state.phase !== 'ready') {
      return <ReadNotice state={state} loading="Cargando inscripciones…" failed="No se pudieron cargar las inscripciones." onRetry={reload} />;
    }
    const total = state.data.enrollments.length;
    if (total === 0) return <p className="members-page__notice">Todavía no hay chicos inscriptos.</p>;

    const shown = filterCampList(state.data, filters, today);
    return (
      <>
        <div className="camp-count">
          <p role="status">
            {shown.length === total ? `${total} ${total === 1 ? 'chico' : 'chicos'}` : `${shown.length} de ${total} ${total === 1 ? 'chico' : 'chicos'}`}
          </p>
          {season && seasonMark(today, season) !== undefined ? <span className="camp-count__today">{`Hoy, ${formatIsoDate(today).slice(0, 5)}`}</span> : null}
        </div>
        {shown.length > 0 ? (
          <EnrollmentTable enrollments={shown} charged={state.data.charged} season={season} today={today} onOpen={onOpen} />
        ) : (
          <div className="members-page__notice camp-empty">
            <p>Ningún chico coincide con la búsqueda o los filtros.</p>
            <button type="button" className="button button--secondary" onClick={() => onFilter(NO_LIST_FILTERS)}>Quitar filtros</button>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className="camp-actions">
        <button type="button" className="button button--secondary" onClick={onPrint}>Imprimir listado</button>
        {canManage ? <button type="button" className="button button--primary" onClick={onNew}>Nueva inscripción</button> : null}
      </div>
      <CampBoard counts={state.phase === 'ready' ? countCampList(state.data, today) : undefined} filters={filters} onFilter={onFilter} />
      <section className="card camp-list" aria-label="Inscriptos">
        <h2 className="visually-hidden">Inscriptos</h2>
        <div className="members-filters camp-filters" role="search">
          <input
            type="search"
            className="members-filters__input"
            aria-label="Buscar por nombre o DNI"
            placeholder="Buscar por nombre o DNI"
            autoComplete="off"
            value={filters.text}
            onChange={(event) => onFilter({ ...filters, text: event.target.value })}
          />
          <div className="segmented" role="radiogroup" aria-label="Modalidad">
            {MODALITY_OPTIONS.map(({ value, label }) => (
              <label key={value} className="segmented__option">
                <input
                  type="radio"
                  name="camp-modality"
                  value={value}
                  checked={filters.modality === value}
                  onChange={() => onFilter({ ...filters, modality: value as CampListFilters['modality'] })}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>
        {body()}
      </section>
    </>
  );
}
