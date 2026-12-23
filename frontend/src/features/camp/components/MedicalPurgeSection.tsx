import { useState } from 'react';
import { purgeCampMedicalRecords } from '../services/camp-enrollment-api';
import { describeCampError } from '../utils/camp-labels';

function describeCount(count: number): string {
  if (count === 0) return 'No había fichas médicas para borrar.';
  return count === 1 ? 'Se borró 1 ficha médica.' : `Se borraron ${count} fichas médicas.`;
}

/** "Fichas médicas": the manual deletion of the season's records, after a confirmation. */
export function MedicalPurgeSection() {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState<number>();
  const [failure, setFailure] = useState<string>();

  function ask(open: boolean) {
    setConfirming(open);
    setDeleted(undefined);
    setFailure(undefined);
  }

  async function purge() {
    setBusy(true);
    setFailure(undefined);
    try {
      const { count } = await purgeCampMedicalRecords();
      setDeleted(count);
      setConfirming(false);
    } catch (error) {
      setFailure(describeCampError(error));
    }
    setBusy(false);
  }

  return (
    <section className="card pricing-section" aria-labelledby="camp-medical-purge-title">
      <h2 id="camp-medical-purge-title" className="pricing-section__title">Fichas médicas</h2>
      <p className="member-form__hint">Las fichas médicas de la temporada se borran solas cuando termina.</p>
      {confirming ? (
        <>
          <p className="form-alert">
            Se van a borrar las fichas médicas de las inscripciones de la temporada guardada. Esta acción no se puede deshacer y
            esas fichas no se podrán volver a cargar. Las inscripciones y los cobros se conservan.
          </p>
          {failure ? <p className="form-alert" role="alert">{failure}</p> : null}
          <div className="member-form__actions">
            <button type="button" className="button button--primary" disabled={busy} onClick={() => void purge()}>{busy ? 'Borrando…' : 'Confirmar borrado'}</button>
            <button type="button" className="button button--secondary" disabled={busy} onClick={() => ask(false)}>Cancelar</button>
          </div>
        </>
      ) : (
        <>
          {deleted === undefined ? null : <p className="pricing-notice" role="status">{describeCount(deleted)}</p>}
          <div className="member-form__actions">
            <button type="button" className="button button--secondary" onClick={() => ask(true)}>Borrar las fichas médicas de la temporada</button>
          </div>
        </>
      )}
    </section>
  );
}
