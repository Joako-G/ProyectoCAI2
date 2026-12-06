import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { foldText } from '../../shared/text.js';
import { changedFields } from '../audit/audit.fields.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import type { RentalRepository, RentalTransaction } from './rental.repository.js';
import type { RentalAgreement, RentalKind, RentalRows, RentalSpace, RentalTenant } from './rental.types.js';
import { parseAgreementCreateBody, parseAgreementUpdateBody, parseSpaceBody, parseTenantBody } from './rental.validation.js';

export interface RentalCatalogDeps {
  repository: RentalRepository;
  audit: AuditRecorder;
  now?: () => Date;
}

const entityTypeOf = { space: 'rental_space', tenant: 'rental_tenant', agreement: 'rental_agreement' } as const;
const labelOf: Record<RentalKind, string> = { space: 'Space', tenant: 'Tenant', agreement: 'Agreement' };

const byName = (a: { name: string }, b: { name: string }) => foldText(a.name).localeCompare(foldText(b.name));

/**
 * Spaces, tenants and agreements: the head secretary's catalogs. Who may call is enforced by the routes; every change is
 * audited by id and changed field names only, never by value. Nothing is deleted: a record is deactivated instead.
 *
 * The rules that depend on other rows (a space name is unique ignoring case and accents, inactive spaces included; one
 * active agreement per tenant and space) are constraints of the database, which the repository answers as a
 * `ConflictError`, so two requests arriving together can never both pass a check.
 */
export function createRentalCatalogService({ repository, audit, now = () => new Date() }: RentalCatalogDeps) {
  type Row<K extends RentalKind> = RentalRows[K];

  async function find<K extends RentalKind>(tx: RentalTransaction, kind: K, id: string): Promise<Row<K>> {
    const found = await tx.get(kind, id, 'update');
    if (!found) throw new NotFoundError(`${labelOf[kind]} not found`);
    return found;
  }

  function assertActive(row: { active: boolean }, kind: RentalKind) {
    if (!row.active) throw new ConflictError(`${labelOf[kind]} is inactive`);
  }

  async function create<K extends RentalKind>(kind: K, actorId: string, build: (tx: RentalTransaction) => Promise<Row<K>>): Promise<Row<K>> {
    const created = await repository.inTransaction(async (tx) => {
      const row = await build(tx);
      await tx.insert(kind, row);
      return row;
    });
    await audit.record({ actorId, action: 'create', entityType: entityTypeOf[kind], entityId: created.id });
    return created;
  }

  async function update<K extends RentalKind>(kind: K, id: string, actorId: string, build: (current: Row<K>) => Row<K>): Promise<Row<K>> {
    const { before, updated } = await repository.inTransaction(async (tx) => {
      const current = await find(tx, kind, id);
      const row = build(current);
      await tx.update(kind, row);
      return { before: current, updated: row };
    });
    await audit.record({ actorId, action: 'update', entityType: entityTypeOf[kind], entityId: updated.id, changedFields: changedFields({ ...before }, { ...updated }) });
    return updated;
  }

  async function setActive<K extends RentalKind>(kind: K, id: string, active: boolean, actorId: string): Promise<Row<K>> {
    const changed = await repository.inTransaction(async (tx) => {
      const current = await find(tx, kind, id);
      if (current.active === active) throw new ConflictError(`${labelOf[kind]} is already ${active ? 'active' : 'inactive'}`);
      // Reactivating an agreement must not leave two active ones for the same tenant and space: the repository refuses it.
      const row = { ...current, active };
      await tx.update(kind, row);
      return row;
    });
    await audit.record({ actorId, action: active ? 'reactivate' : 'deactivate', entityType: entityTypeOf[kind], entityId: changed.id });
    return changed;
  }

  return {
    async listSpaces(): Promise<RentalSpace[]> {
      return (await repository.read()).spaces.sort(byName);
    },
    async listTenants(): Promise<RentalTenant[]> {
      return (await repository.read()).tenants.sort(byName);
    },
    async listAgreements(): Promise<RentalAgreement[]> {
      return (await repository.read()).agreements;
    },

    async createSpace(raw: unknown, actorId: string): Promise<RentalSpace> {
      const input = parseSpaceBody(raw);
      return create('space', actorId, async () => ({ id: randomUUID(), name: input.name, active: true, createdAt: now().toISOString() }));
    },
    async updateSpace(id: string, raw: unknown, actorId: string): Promise<RentalSpace> {
      const input = parseSpaceBody(raw);
      return update('space', id, actorId, (current) => ({ ...current, name: input.name }));
    },
    deactivateSpace: (id: string, actorId: string) => setActive('space', id, false, actorId),
    reactivateSpace: (id: string, actorId: string) => setActive('space', id, true, actorId),

    async createTenant(raw: unknown, actorId: string): Promise<RentalTenant> {
      const input = parseTenantBody(raw);
      return create('tenant', actorId, async () => ({ id: randomUUID(), ...input, active: true, createdAt: now().toISOString() }));
    },
    // A whole-record update: a contact or tax id left out is cleared.
    async updateTenant(id: string, raw: unknown, actorId: string): Promise<RentalTenant> {
      const input = parseTenantBody(raw);
      return update('tenant', id, actorId, ({ contact: _contact, taxId: _taxId, ...current }) => ({ ...current, ...input }));
    },
    deactivateTenant: (id: string, actorId: string) => setActive('tenant', id, false, actorId),
    reactivateTenant: (id: string, actorId: string) => setActive('tenant', id, true, actorId),

    async createAgreement(raw: unknown, actorId: string): Promise<RentalAgreement> {
      const input = parseAgreementCreateBody(raw);
      return create('agreement', actorId, async (tx) => {
        // Shared locks: the tenant and the space cannot be deactivated until this agreement is stored.
        const tenant = await tx.get('tenant', input.tenantId, 'share');
        if (!tenant) throw new ValidationError({ tenantId: 'Unknown tenant' });
        const space = await tx.get('space', input.spaceId, 'share');
        if (!space) throw new ValidationError({ spaceId: 'Unknown space' });
        assertActive(tenant, 'tenant');
        assertActive(space, 'space');
        return { id: randomUUID(), ...input, active: true, createdAt: now().toISOString() };
      });
    },
    async updateAgreement(id: string, raw: unknown, actorId: string): Promise<RentalAgreement> {
      const { monthlyAmount } = parseAgreementUpdateBody(raw);
      return update('agreement', id, actorId, (current) => ({ ...current, monthlyAmount }));
    },
    deactivateAgreement: (id: string, actorId: string) => setActive('agreement', id, false, actorId),
    reactivateAgreement: (id: string, actorId: string) => setActive('agreement', id, true, actorId),
  };
}

export type RentalCatalogService = ReturnType<typeof createRentalCatalogService>;
