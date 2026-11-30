import type { FormEvent, ReactNode } from 'react';
import { useRentalCatalog, type RentalCatalogState } from '../hooks/useRentalCatalog';
import type { RentalFailure } from '../utils/rental-format';

type ReadyCatalog = Extract<RentalCatalogState, { phase: 'ready' }>;

interface CatalogFrameProps {
  /** Name of the region and heading. */
  title: string;
  /** Rendered once the catalog is read; `reload` reads it again. */
  children: (catalog: ReadyCatalog, reload: () => void) => ReactNode;
}

/** A catalog section: its heading, the loading and failure states, and the content once the catalog is read. */
export function CatalogFrame({ title, children }: CatalogFrameProps) {
  const { state, reload } = useRentalCatalog();
  return (
    <section className="card payments-section" aria-label={title}>
      <h2 className="payments-section__title">{title}</h2>
      {state.phase === 'loading' ? <p className="members-page__notice" role="status">Cargando…</p> : null}
      {state.phase === 'error' ? (
        <div className="members-page__notice members-page__notice--error" role="alert">
          <p><strong>No se pudo cargar el listado.</strong> {state.message}</p>
          <button type="button" className="button button--secondary" onClick={reload}>Reintentar</button>
        </div>
      ) : null}
      {state.phase === 'ready' ? children(state, reload) : null}
    </section>
  );
}

export function ActiveChip({ active }: { active: boolean }) {
  return <span className={`status-chip status-chip--${active ? 'active' : 'inactive'}`}>{active ? 'Activo' : 'Inactivo'}</span>;
}

interface RowActionsProps {
  /** Names the record in the accessible name of each button, for example "Café del Club". */
  label: string;
  active: boolean;
  onEdit: () => void;
  onToggle: () => void;
}

/** Edit and deactivate or reactivate of one record; nothing in the catalogs is ever deleted. */
export function RowActions({ label, active, onEdit, onToggle }: RowActionsProps) {
  return (
    <div className="disciplines-table__actions">
      <button type="button" className="button button--secondary" aria-label={`Editar ${label}`} onClick={onEdit}>Editar</button>
      {active ? (
        <button type="button" className="button button--danger" aria-label={`Dar de baja ${label}`} onClick={onToggle}>Dar de baja</button>
      ) : (
        <button type="button" className="button button--primary" aria-label={`Reactivar ${label}`} onClick={onToggle}>Reactivar</button>
      )}
    </div>
  );
}

interface CatalogFormProps {
  title: string;
  canSave: boolean;
  busy: boolean;
  failure?: RentalFailure;
  onSubmit: () => void;
  onCancel: () => void;
  children: ReactNode;
}

/** The shell of the create and edit forms of the catalogs: fields, the failure and Guardar / Cancelar. */
export function CatalogForm({ title, canSave, busy, failure, onSubmit, onCancel, children }: CatalogFormProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSave && !busy) onSubmit();
  }

  return (
    <form className="member-form" noValidate onSubmit={handleSubmit}>
      <h3 className="payments-section__title">{title}</h3>
      {children}
      {failure ? <p className="form-alert" role="alert">{failure.message}</p> : null}
      <div className="member-form__actions">
        <button type="submit" className="button button--primary" disabled={!canSave || busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" className="button button--secondary" disabled={busy} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}
