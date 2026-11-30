import { useState } from 'react';
import { useCatalogActions } from '../hooks/useCatalogActions';
import { createTenant, deactivateTenant, reactivateTenant, updateTenant } from '../services/rentals-api';
import type { RentalTenant, TenantInput } from '../types/rental';
import { formatTaxId, type RentalFailure } from '../utils/rental-format';
import { ActiveChip, CatalogForm, CatalogFrame, RowActions } from './CatalogParts';
import { FormField } from './FormField';

const MAX_NAME_LENGTH = 80;
const MAX_CONTACT_LENGTH = 200;
const MAX_TAX_ID_LENGTH = 16;

interface TenantFormProps {
  tenant?: RentalTenant;
  onSave: (input: TenantInput) => Promise<RentalFailure | undefined>;
  onCancel: () => void;
}

function TenantForm({ tenant, onSave, onCancel }: TenantFormProps) {
  const [name, setName] = useState(tenant?.name ?? '');
  const [contact, setContact] = useState(tenant?.contact ?? '');
  const [taxId, setTaxId] = useState(tenant?.taxId ?? '');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<RentalFailure>();

  async function handleSubmit() {
    setBusy(true);
    setFailure(undefined);
    // The server replaces the whole record, so a cleared contact or tax id is simply left out.
    const failed = await onSave({ name: name.trim(), ...(contact.trim() ? { contact: contact.trim() } : {}), ...(taxId.trim() ? { taxId: taxId.trim() } : {}) });
    setBusy(false);
    setFailure(failed);
  }

  return (
    <CatalogForm title={tenant ? 'Editar inquilino' : 'Nuevo inquilino'} canSave={name.trim() !== ''} busy={busy} failure={failure} onSubmit={handleSubmit} onCancel={onCancel}>
      <FormField label="Nombre" error={failure?.fieldErrors.name}>
        {(control) => <input {...control} type="text" autoComplete="off" maxLength={MAX_NAME_LENGTH} value={name} onChange={(event) => setName(event.target.value)} />}
      </FormField>
      <FormField label="Contacto" error={failure?.fieldErrors.contact}>
        {(control) => <input {...control} type="text" autoComplete="off" maxLength={MAX_CONTACT_LENGTH} value={contact} onChange={(event) => setContact(event.target.value)} />}
      </FormField>
      <FormField label="CUIT/DNI" error={failure?.fieldErrors.taxId}>
        {(control) => <input {...control} type="text" inputMode="numeric" autoComplete="off" maxLength={MAX_TAX_ID_LENGTH} value={taxId} onChange={(event) => setTaxId(event.target.value)} />}
      </FormField>
    </CatalogForm>
  );
}

/** The tenants: everyone with `payments:read` sees them, only `rentals:manage` holders change them. */
export function TenantsPanel({ canManage }: { canManage: boolean }) {
  return (
    <CatalogFrame title="Inquilinos">
      {({ tenants }, reload) => <TenantsList tenants={tenants} canManage={canManage} reload={reload} />}
    </CatalogFrame>
  );
}

function TenantsList({ tenants, canManage, reload }: { tenants: RentalTenant[]; canManage: boolean; reload: () => void }) {
  const { error, toggle, save } = useCatalogActions(reload);
  // `'new'` is the create form, a tenant is its edit form.
  const [editing, setEditing] = useState<RentalTenant | 'new'>();

  async function handleSave(input: TenantInput) {
    const failed = await save(() => (editing === 'new' || !editing ? createTenant(input) : updateTenant(editing.id, input)));
    if (!failed) setEditing(undefined);
    return failed;
  }

  return (
    <>
      {canManage ? (
        <div className="member-form__actions">
          <button type="button" className="button button--primary" onClick={() => setEditing('new')}>Nuevo inquilino</button>
        </div>
      ) : null}
      {error ? <p className="form-alert" role="alert">{error}</p> : null}
      {editing ? <TenantForm key={editing === 'new' ? 'new' : editing.id} tenant={editing === 'new' ? undefined : editing} onSave={handleSave} onCancel={() => setEditing(undefined)} /> : null}
      {tenants.length === 0 ? <p className="members-page__notice">Todavía no hay inquilinos registrados.</p> : (
        <div className="desk-card__scroll">
          <table className="members-table members-table--stack">
            <caption className="visually-hidden">Listado de inquilinos</caption>
            <thead>
              <tr className="table-head">
                <th scope="col">Inquilino</th>
                <th scope="col">Contacto</th>
                <th scope="col">CUIT/DNI</th>
                <th scope="col">Estado</th>
                {canManage ? <th scope="col">Acciones</th> : null}
              </tr>
            </thead>
            <tbody>
              {tenants.map((tenant) => (
                <tr key={tenant.id}>
                  <td><span className="members-table__name">{tenant.name}</span></td>
                  <td data-label="Contacto">{tenant.contact ?? '—'}</td>
                  <td className="members-table__mono" data-label="CUIT/DNI">{tenant.taxId ? formatTaxId(tenant.taxId) : '—'}</td>
                  <td data-label="Estado"><ActiveChip active={tenant.active} /></td>
                  {canManage ? (
                    <td>
                      <RowActions
                        label={tenant.name}
                        active={tenant.active}
                        onEdit={() => setEditing(tenant)}
                        onToggle={() => void toggle(() => (tenant.active ? deactivateTenant(tenant.id) : reactivateTenant(tenant.id)))}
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
