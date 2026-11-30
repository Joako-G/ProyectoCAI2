import { useState } from 'react';
import { formatPesos } from '../../pricing/utils/pricing-format';
import { useCatalogActions } from '../hooks/useCatalogActions';
import { createAgreement, deactivateAgreement, reactivateAgreement, updateAgreement } from '../services/rentals-api';
import type { RentalAgreement, RentalSpace, RentalTenant } from '../types/rental';
import { parseAmount, type RentalFailure } from '../utils/rental-format';
import { AmountField } from './AmountField';
import { ActiveChip, CatalogForm, CatalogFrame, RowActions } from './CatalogParts';
import { FormField } from './FormField';

interface AgreementFormProps {
  /** The tenants and spaces an agreement can be created for: the active ones. */
  tenants: RentalTenant[];
  spaces: RentalSpace[];
  /** Present when editing: only its amount changes, so its tenant and space are shown, not chosen. */
  agreement?: RentalAgreement;
  tenantName: (id: string) => string;
  spaceName: (id: string) => string;
  onSave: (tenantId: string, spaceId: string, monthlyAmount: number) => Promise<RentalFailure | undefined>;
  onCancel: () => void;
}

function AgreementForm({ tenants, spaces, agreement, tenantName, spaceName, onSave, onCancel }: AgreementFormProps) {
  const [tenantId, setTenantId] = useState(agreement?.tenantId ?? '');
  const [spaceId, setSpaceId] = useState(agreement?.spaceId ?? '');
  const [amount, setAmount] = useState(agreement ? String(agreement.monthlyAmount) : '');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<RentalFailure>();
  const monthlyAmount = parseAmount(amount);

  async function handleSubmit() {
    if (monthlyAmount === undefined) return;
    setBusy(true);
    setFailure(undefined);
    const failed = await onSave(tenantId, spaceId, monthlyAmount);
    setBusy(false);
    setFailure(failed);
  }

  const canSave = monthlyAmount !== undefined && tenantId !== '' && spaceId !== '';
  return (
    <CatalogForm title={agreement ? 'Editar convenio' : 'Nuevo convenio'} canSave={canSave} busy={busy} failure={failure} onSubmit={handleSubmit} onCancel={onCancel}>
      {agreement ? (
        <p className="payments-meta">{tenantName(agreement.tenantId)} · {spaceName(agreement.spaceId)}</p>
      ) : (
        <>
          <FormField label="Inquilino" error={failure?.fieldErrors.tenantId}>
            {(control) => (
              <select {...control} value={tenantId} onChange={(event) => setTenantId(event.target.value)}>
                <option value="">Elija un inquilino</option>
                {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
              </select>
            )}
          </FormField>
          <FormField label="Espacio" error={failure?.fieldErrors.spaceId}>
            {(control) => (
              <select {...control} value={spaceId} onChange={(event) => setSpaceId(event.target.value)}>
                <option value="">Elija un espacio</option>
                {spaces.map((space) => <option key={space.id} value={space.id}>{space.name}</option>)}
              </select>
            )}
          </FormField>
        </>
      )}
      <AmountField label="Importe mensual" value={amount} error={failure?.fieldErrors.monthlyAmount} onChange={setAmount} />
    </CatalogForm>
  );
}

/** What each tenant pays for each space: everyone with `payments:read` sees them, only `rentals:manage` holders change them. */
export function AgreementsPanel({ canManage }: { canManage: boolean }) {
  return (
    <CatalogFrame title="Convenios">
      {(catalog, reload) => <AgreementsList {...catalog} canManage={canManage} reload={reload} />}
    </CatalogFrame>
  );
}

interface AgreementsListProps {
  agreements: RentalAgreement[];
  tenants: RentalTenant[];
  spaces: RentalSpace[];
  canManage: boolean;
  reload: () => void;
}

function AgreementsList({ agreements, tenants, spaces, canManage, reload }: AgreementsListProps) {
  const { error, toggle, save } = useCatalogActions(reload);
  // `'new'` is the create form, an agreement is its edit form.
  const [editing, setEditing] = useState<RentalAgreement | 'new'>();
  // An agreement may belong to a tenant or a space that is now inactive, so the names come from the whole catalog.
  const tenantName = (id: string) => tenants.find((tenant) => tenant.id === id)?.name ?? id;
  const spaceName = (id: string) => spaces.find((space) => space.id === id)?.name ?? id;
  const label = (agreement: RentalAgreement) => `convenio de ${tenantName(agreement.tenantId)} en ${spaceName(agreement.spaceId)}`;

  async function handleSave(tenantId: string, spaceId: string, monthlyAmount: number) {
    const failed = await save(() => (editing === 'new' || !editing ? createAgreement({ tenantId, spaceId, monthlyAmount }) : updateAgreement(editing.id, monthlyAmount)));
    if (!failed) setEditing(undefined);
    return failed;
  }

  return (
    <>
      {canManage ? (
        <div className="member-form__actions">
          <button type="button" className="button button--primary" onClick={() => setEditing('new')}>Nuevo convenio</button>
        </div>
      ) : null}
      {error ? <p className="form-alert" role="alert">{error}</p> : null}
      {editing ? (
        <AgreementForm
          key={editing === 'new' ? 'new' : editing.id}
          tenants={tenants.filter(({ active }) => active)}
          spaces={spaces.filter(({ active }) => active)}
          agreement={editing === 'new' ? undefined : editing}
          tenantName={tenantName}
          spaceName={spaceName}
          onSave={handleSave}
          onCancel={() => setEditing(undefined)}
        />
      ) : null}
      {agreements.length === 0 ? <p className="members-page__notice">Todavía no hay convenios registrados.</p> : (
        <div className="desk-card__scroll">
          <table className="members-table members-table--stack">
            <caption className="visually-hidden">Listado de convenios</caption>
            <thead>
              <tr className="table-head">
                <th scope="col">Inquilino</th>
                <th scope="col">Espacio</th>
                <th scope="col">Importe mensual</th>
                <th scope="col">Estado</th>
                {canManage ? <th scope="col">Acciones</th> : null}
              </tr>
            </thead>
            <tbody>
              {agreements.map((agreement) => (
                <tr key={agreement.id}>
                  <td><span className="members-table__name">{tenantName(agreement.tenantId)}</span></td>
                  <td data-label="Espacio">{spaceName(agreement.spaceId)}</td>
                  <td data-label="Importe mensual">{formatPesos(agreement.monthlyAmount)}</td>
                  <td data-label="Estado"><ActiveChip active={agreement.active} /></td>
                  {canManage ? (
                    <td>
                      <RowActions
                        label={label(agreement)}
                        active={agreement.active}
                        onEdit={() => setEditing(agreement)}
                        onToggle={() => void toggle(() => (agreement.active ? deactivateAgreement(agreement.id) : reactivateAgreement(agreement.id)))}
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
