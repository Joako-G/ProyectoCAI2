import { useCampSeason } from '../hooks/useCampSeason';
import { MedicalPurgeSection } from './MedicalPurgeSection';
import { SeasonForm } from './SeasonForm';

/** Container of the season and its tariffs, with the deletion of its medical records for who may do it. */
export function SeasonPanel({ canManage, canReadMedical = false }: { canManage: boolean; canReadMedical?: boolean }) {
  const { state, save, reload, submit } = useCampSeason();

  if (state.phase === 'loading') {
    return <section className="card members-page" aria-label="Temporada"><p className="members-page__notice" role="status">Cargando temporada…</p></section>;
  }

  if (state.phase === 'error') {
    return (
      <section className="card members-page" aria-label="Temporada">
        <div className="members-page__notice members-page__notice--error" role="alert">
          <p><strong>No se pudo cargar la temporada.</strong> {state.message}</p>
          <button type="button" className="button button--secondary" onClick={reload}>Reintentar</button>
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="card pricing-section" aria-labelledby="camp-season-title">
        <h2 id="camp-season-title" className="pricing-section__title">Temporada y aranceles</h2>
        <SeasonForm season={state.season} canManage={canManage} save={save} onSubmit={(season) => void submit(season)} />
      </section>
      {canManage && canReadMedical ? <MedicalPurgeSection /> : null}
    </>
  );
}
