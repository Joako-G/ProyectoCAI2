import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { foldText } from '../../shared/text.js';
import { changedFields } from '../audit/audit.fields.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import type { RentalRepository } from './rental.repository.js';
import type { RentalAgreement, RentalData, RentalSpace, RentalTenant } from './rental.types.js';
import { parseAgreementCreateBody, parseAgreementUpdateBody, parseSpaceBody, parseTenantBody } from './rental.validation.js';

export interface RentalCatalogDeps {
  repository: RentalRepository;
  audit: AuditRecorder;
  now?: () => Date;
}

type Kind = 'space' | 'tenant' | 'agreement';
type Collection = 'spaces' | 'tenants' | 'agreements';

const collectionOf: Record<Kind, Collection> = { space: 'spaces', tenant: 'tenants', agreement: 'agreements' };
const entityTypeOf = { space: 'rental_space', tenant: 'rental_tenant', agreement: 'rental_agreement' } as const;
const labelOf: Record<Kind, string> = { space: 'Space', tenant: 'Tenant', agreement: 'Agreement' };

const byName = (a: { name: string }, b: { name: string }) => foldText(a.name).localeCompare(foldText(b.name));

/**
 * Spaces, tenants and agreements: the head secretary's catalogs. Who may call is enforced by the routes; every change is
 * audited by id and changed field names only, never by value. Nothing is deleted: a record is deactivated instead.
 */
export function createRentalCatalogService({ repository, audit, now = () => new Date() }: RentalCatalogDeps) {
  type Row<K extends Kind> = K extends 'space' ? RentalSpace : K extends 'tenant' ? RentalTenant : RentalAgreement;

  function find<K extends Kind>(data: RentalData, kind: K, id: string): Row<K> {
    const found = (data[collectionOf[kind]] as Array<Row<K>>).find((row) => row.id === id);
    if (!found) throw new NotFoundError(`${labelOf[kind]} not found`);
    return found;
  }

  // Replaces one row of a collection and returns the whole store.
  function replace<K extends Kind>(data: RentalData, kind: K, row: Row<K>): RentalData {
    const rows = (data[collectionOf[kind]] as Array<Row<K>>).map((current) => (current.id === row.id ? row : current));
    return { ...data, [collectionOf[kind]]: rows };
  }

  function assertActive(row: { active: boolean }, kind: Kind) {
    if (!row.active) throw new ConflictError(`${labelOf[kind]} is inactive`);
  }

  // Names are unique ignoring case and accents (as the disciplines are), inactive spaces included.
  function assertSpaceNameAvailable(data: RentalData, name: string, ownId?: string) {
    const wanted = foldText(name);
    if (data.spaces.some((space) => foldText(space.name) === wanted && space.id !== ownId)) {
      throw new ConflictError('A space with this name already exists');
    }
  }

  // One active agreement per tenant and space.
  function assertNoActiveAgreement(data: RentalData, tenantId: string, spaceId: string, ownId?: string) {
    if (data.agreements.some((agreement) => agreement.active && agreement.tenantId === tenantId && agreement.spaceId === spaceId && agreement.id !== ownId)) {
      throw new ConflictError('This tenant already has an active agreement for this space');
    }
  }

  async function create<K extends Kind>(kind: K, actorId: string, build: (data: RentalData) => Row<K>): Promise<Row<K>> {
    const created = await repository.mutate((data) => {
      const row = build(data);
      return { data: { ...data, [collectionOf[kind]]: [...(data[collectionOf[kind]] as Array<Row<K>>), row] }, result: row };
    });
    await audit.record({ actorId, action: 'create', entityType: entityTypeOf[kind], entityId: created.id });
    return created;
  }

  async function update<K extends Kind>(kind: K, id: string, actorId: string, build: (data: RentalData, current: Row<K>) => Row<K>): Promise<Row<K>> {
    let before!: Row<K>;
    const updated = await repository.mutate((data) => {
      before = find(data, kind, id);
      const row = build(data, before);
      return { data: replace(data, kind, row), result: row };
    });
    await audit.record({ actorId, action: 'update', entityType: entityTypeOf[kind], entityId: updated.id, changedFields: changedFields({ ...before }, { ...updated }) });
    return updated;
  }

  async function setActive<K extends Kind>(kind: K, id: string, active: boolean, actorId: string, check?: (data: RentalData, current: Row<K>) => void): Promise<Row<K>> {
    const changed = await repository.mutate((data) => {
      const current = find(data, kind, id);
      if (current.active === active) throw new ConflictError(`${labelOf[kind]} is already ${active ? 'active' : 'inactive'}`);
      check?.(data, current);
      const row = { ...current, active };
      return { data: replace(data, kind, row), result: row };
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
      return create('space', actorId, (data) => {
        assertSpaceNameAvailable(data, input.name);
        return { id: randomUUID(), name: input.name, active: true, createdAt: now().toISOString() };
      });
    },
    async updateSpace(id: string, raw: unknown, actorId: string): Promise<RentalSpace> {
      const input = parseSpaceBody(raw);
      return update('space', id, actorId, (data, current) => {
        assertSpaceNameAvailable(data, input.name, id);
        return { ...current, name: input.name };
      });
    },
    deactivateSpace: (id: string, actorId: string) => setActive('space', id, false, actorId),
    reactivateSpace: (id: string, actorId: string) => setActive('space', id, true, actorId),

    async createTenant(raw: unknown, actorId: string): Promise<RentalTenant> {
      const input = parseTenantBody(raw);
      return create('tenant', actorId, () => ({ id: randomUUID(), ...input, active: true, createdAt: now().toISOString() }));
    },
    // A whole-record update: a contact or tax id left out is cleared.
    async updateTenant(id: string, raw: unknown, actorId: string): Promise<RentalTenant> {
      const input = parseTenantBody(raw);
      return update('tenant', id, actorId, (_data, { contact: _contact, taxId: _taxId, ...current }) => ({ ...current, ...input }));
    },
    deactivateTenant: (id: string, actorId: string) => setActive('tenant', id, false, actorId),
    reactivateTenant: (id: string, actorId: string) => setActive('tenant', id, true, actorId),

    async createAgreement(raw: unknown, actorId: string): Promise<RentalAgreement> {
      const input = parseAgreementCreateBody(raw);
      return create('agreement', actorId, (data) => {
        const tenant = data.tenants.find((row) => row.id === input.tenantId);
        if (!tenant) throw new ValidationError({ tenantId: 'Unknown tenant' });
        const space = data.spaces.find((row) => row.id === input.spaceId);
        if (!space) throw new ValidationError({ spaceId: 'Unknown space' });
        assertActive(tenant, 'tenant');
        assertActive(space, 'space');
        assertNoActiveAgreement(data, input.tenantId, input.spaceId);
        return { id: randomUUID(), ...input, active: true, createdAt: now().toISOString() };
      });
    },
    async updateAgreement(id: string, raw: unknown, actorId: string): Promise<RentalAgreement> {
      const { monthlyAmount } = parseAgreementUpdateBody(raw);
      return update('agreement', id, actorId, (_data, current) => ({ ...current, monthlyAmount }));
    },
    deactivateAgreement: (id: string, actorId: string) => setActive('agreement', id, false, actorId),
    // Reactivating must not leave two active agreements for the same tenant and space.
    reactivateAgreement: (id: string, actorId: string) =>
      setActive('agreement', id, true, actorId, (data, current) => assertNoActiveAgreement(data, current.tenantId, current.spaceId, current.id)),
  };
}

export type RentalCatalogService = ReturnType<typeof createRentalCatalogService>;
