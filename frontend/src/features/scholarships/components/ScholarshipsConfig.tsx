import { useCallback, useEffect, useState } from 'react';
import { ModalDialog } from '../../members/components/ModalDialog';
import type { Period } from '../../payments/types/payment';
import { createScholarshipType, fetchScholarships, fetchScholarshipTypes, setScholarshipTypeActive, updateScholarshipType } from '../services/scholarships-api';
import type { ScholarshipRow, ScholarshipType } from '../types/scholarship';
import { coverageLabel, describeScholarshipError, durationLabel, scholarshipState, spanLabel, STATE_LABEL } from '../utils/scholarship-format';
import { ScholarshipTypeForm } from './ScholarshipTypeForm';

type State = { phase: 'loading' } | { phase: 'error'; message: string } | { phase: 'ready'; types: ScholarshipType[]; scholars: ScholarshipRow[] };
type Dialog = { name: 'form'; type?: ScholarshipType } | { name: 'status'; type: ScholarshipType };

/** With the activity fee covered in full nothing is left to pay late, so the switch says nothing about that kind. */
function surchargeLabel({ coverage: { activityFee }, surcharge }: ScholarshipType): string {
  if (activityFee.kind === 'percent' && activityFee.value === 100) return 'No corresponde';
  return surcharge ? 'Sí' : 'No';
}

/** Configuración, Becas: the kinds of scholarship the club gives and, below, who holds one now or from a later month. */
export function ScholarshipsConfig({ canWrite, period }: { canWrite: boolean; period: Period }) {
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState<Dialog>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const reload = useCallback(() => setAttempt((current) => current + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([fetchScholarshipTypes('all', controller.signal), fetchScholarships(undefined, controller.signal)]).then(
      ([types, scholars]) => {
        if (!controller.signal.aborted) setState({ phase: 'ready', types, scholars });
      },
      (caught: unknown) => {
        if (!controller.signal.aborted) setState({ phase: 'error', message: describeScholarshipError(caught) });
      },
    );
    return () => controller.abort();
  }, [attempt]);

  function open(next?: Dialog) {
    setError(undefined);
    setDialog(next);
  }

  // Every write re-reads the list, so the screen shows what the server stored.
  async function run(write: () => Promise<unknown>) {
    setSaving(true);
    setError(undefined);
    try {
      await write();
      setDialog(undefined);
      reload();
    } catch (caught) {
      setError(describeScholarshipError(caught));
    } finally {
      setSaving(false);
    }
  }

  if (state.phase === 'loading') return <p className="members-page__notice" role="status">Cargando becas…</p>;
  if (state.phase === 'error') {
    return (
      <div className="members-page__notice members-page__notice--error" role="alert">
        <p><strong>No se pudieron cargar las becas.</strong> {state.message}</p>
        <button type="button" className="button button--secondary" onClick={reload}>Reintentar</button>
      </div>
    );
  }

  const live = state.scholars
    .map((scholar) => ({ scholar, status: scholarshipState(scholar, period) }))
    .filter(({ status }) => status === 'current' || status === 'upcoming');

  return (
    <div className="categories-view">
      <div className="members-toolbar">
        <p className="member-form__hint scholarships-intro">La beca se otorga desde la ficha del socio, o en el alta si es nuevo.</p>
        {canWrite ? <button type="button" className="button button--primary" onClick={() => open({ name: 'form' })}>Nueva beca</button> : null}
      </div>

      {state.types.length === 0 ? <p className="members-page__notice" role="status">Todavía no hay becas cargadas.</p> : (
        <table className="members-table members-table--stack">
          <caption className="visually-hidden">Tipos de beca</caption>
          <thead>
            <tr className="table-head">
              <th scope="col">Beca</th>
              <th scope="col">Cubre</th>
              <th scope="col">Vencimiento</th>
              <th scope="col">Recargo</th>
              <th scope="col">Estado</th>
              {canWrite ? <th scope="col">Acciones</th> : null}
            </tr>
          </thead>
          <tbody>
            {state.types.map((type) => {
              const active = type.status === 'active';
              return (
                <tr key={type.id}>
                  <td><span className="members-table__name">{type.name}</span></td>
                  <td data-label="Cubre">{coverageLabel(type.coverage)}</td>
                  <td data-label="Vencimiento">{durationLabel(type.durationMonths)}</td>
                  <td data-label="Recargo">{surchargeLabel(type)}</td>
                  <td data-label="Estado"><span className={`status-chip status-chip--${type.status}`}>{active ? 'Activa' : 'Inactiva'}</span></td>
                  {canWrite ? (
                    <td>
                      <div className="disciplines-table__actions">
                        <button type="button" className="button button--secondary" aria-label={`Editar ${type.name}`} onClick={() => open({ name: 'form', type })}>Editar</button>
                        <button
                          type="button"
                          className={`button button--${active ? 'danger' : 'primary'}`}
                          aria-label={`${active ? 'Dar de baja' : 'Reactivar'} ${type.name}`}
                          onClick={() => open({ name: 'status', type })}
                        >
                          {active ? 'Dar de baja' : 'Reactivar'}
                        </button>
                      </div>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <h2 className="scholarships-subtitle">Socios becados</h2>
      {live.length === 0 ? <p className="members-page__notice">Ningún socio tiene una beca vigente.</p> : (
        <table className="members-table members-table--stack">
          <caption className="visually-hidden">Socios becados</caption>
          <thead>
            <tr className="table-head">
              <th scope="col">Socio</th>
              <th scope="col">Número</th>
              <th scope="col">Beca</th>
              <th scope="col">Meses</th>
              <th scope="col">Estado</th>
            </tr>
          </thead>
          <tbody>
            {live.map(({ scholar, status }) => (
              <tr key={scholar.id}>
                <td><span className="members-table__name">{scholar.memberName}</span></td>
                <td data-label="Número">{scholar.memberNumber}</td>
                <td data-label="Beca">{scholar.name}</td>
                <td data-label="Meses">{spanLabel(scholar)}</td>
                <td data-label="Estado">{STATE_LABEL[status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {dialog?.name === 'form' ? (
        <ScholarshipTypeForm
          type={dialog.type}
          saving={saving}
          submitError={error}
          onSubmit={(input) => run(() => (dialog.type ? updateScholarshipType(dialog.type.id, input) : createScholarshipType(input)))}
          onCancel={() => open()}
        />
      ) : null}
      {dialog?.name === 'status' ? (
        <StatusDialog
          type={dialog.type}
          saving={saving}
          error={error}
          onConfirm={() => run(() => setScholarshipTypeActive(dialog.type.id, dialog.type.status !== 'active'))}
          onCancel={() => open()}
        />
      ) : null}
    </div>
  );
}

interface StatusDialogProps {
  type: ScholarshipType;
  saving: boolean;
  error?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

function StatusDialog({ type, saving, error, onConfirm, onCancel }: StatusDialogProps) {
  const retiring = type.status === 'active';
  return (
    <ModalDialog
      role="alertdialog"
      title={`${retiring ? 'Dar de baja' : 'Reactivar'} ${type.name}`}
      description={retiring ? 'Deja de ofrecerse para becas nuevas. Los socios que ya la tienen la conservan, y se puede reactivar.' : 'Vuelve a ofrecerse para becas nuevas.'}
      busy={saving}
      onClose={onCancel}
    >
      {error ? <p className="form-alert" role="alert">{error}</p> : null}
      <div className="modal__actions">
        <button type="button" className={`button button--${retiring ? 'danger' : 'primary'}`} disabled={saving} onClick={onConfirm}>
          {saving ? 'Guardando…' : retiring ? 'Confirmar baja' : 'Confirmar reactivación'}
        </button>
        <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>Cancelar</button>
      </div>
    </ModalDialog>
  );
}
