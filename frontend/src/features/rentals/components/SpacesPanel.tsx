import { useState } from 'react';
import { useCatalogActions } from '../hooks/useCatalogActions';
import { createSpace, deactivateSpace, reactivateSpace, updateSpace } from '../services/rentals-api';
import type { RentalSpace } from '../types/rental';
import type { RentalFailure } from '../utils/rental-format';
import { ActiveChip, CatalogForm, CatalogFrame, RowActions } from './CatalogParts';
import { FormField } from './FormField';

const MAX_NAME_LENGTH = 80;

interface SpaceFormProps {
  space?: RentalSpace;
  onSave: (name: string) => Promise<RentalFailure | undefined>;
  onCancel: () => void;
}

function SpaceForm({ space, onSave, onCancel }: SpaceFormProps) {
  const [name, setName] = useState(space?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<RentalFailure>();

  async function handleSubmit() {
    setBusy(true);
    setFailure(undefined);
    const failed = await onSave(name.trim());
    setBusy(false);
    setFailure(failed);
  }

  return (
    <CatalogForm title={space ? 'Editar espacio' : 'Nuevo espacio'} canSave={name.trim() !== ''} busy={busy} failure={failure} onSubmit={handleSubmit} onCancel={onCancel}>
      <FormField label="Nombre" error={failure?.fieldErrors.name}>
        {(control) => <input {...control} type="text" autoComplete="off" maxLength={MAX_NAME_LENGTH} value={name} onChange={(event) => setName(event.target.value)} />}
      </FormField>
    </CatalogForm>
  );
}

/** The spaces that can be rented: everyone with `payments:read` sees them, only `rentals:manage` holders change them. */
export function SpacesPanel({ canManage }: { canManage: boolean }) {
  return (
    <CatalogFrame title="Espacios">
      {({ spaces }, reload) => <SpacesList spaces={spaces} canManage={canManage} reload={reload} />}
    </CatalogFrame>
  );
}

function SpacesList({ spaces, canManage, reload }: { spaces: RentalSpace[]; canManage: boolean; reload: () => void }) {
  const { error, toggle, save } = useCatalogActions(reload);
  // `'new'` is the create form, a space is its edit form.
  const [editing, setEditing] = useState<RentalSpace | 'new'>();

  async function handleSave(name: string) {
    const failed = await save(() => (editing === 'new' || !editing ? createSpace({ name }) : updateSpace(editing.id, { name })));
    if (!failed) setEditing(undefined);
    return failed;
  }

  return (
    <>
      {canManage ? (
        <div className="member-form__actions">
          <button type="button" className="button button--primary" onClick={() => setEditing('new')}>Nuevo espacio</button>
        </div>
      ) : null}
      {error ? <p className="form-alert" role="alert">{error}</p> : null}
      {editing ? <SpaceForm key={editing === 'new' ? 'new' : editing.id} space={editing === 'new' ? undefined : editing} onSave={handleSave} onCancel={() => setEditing(undefined)} /> : null}
      {spaces.length === 0 ? <p className="members-page__notice">Todavía no hay espacios registrados.</p> : (
        <div className="desk-card__scroll">
          <table className="members-table members-table--stack">
            <caption className="visually-hidden">Listado de espacios</caption>
            <thead>
              <tr className="table-head">
                <th scope="col">Espacio</th>
                <th scope="col">Estado</th>
                {canManage ? <th scope="col">Acciones</th> : null}
              </tr>
            </thead>
            <tbody>
              {spaces.map((space) => (
                <tr key={space.id}>
                  <td><span className="members-table__name">{space.name}</span></td>
                  <td data-label="Estado"><ActiveChip active={space.active} /></td>
                  {canManage ? (
                    <td>
                      <RowActions
                        label={space.name}
                        active={space.active}
                        onEdit={() => setEditing(space)}
                        onToggle={() => void toggle(() => (space.active ? deactivateSpace(space.id) : reactivateSpace(space.id)))}
                      />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
