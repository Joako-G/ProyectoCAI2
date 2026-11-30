import { afterEach, describe, expect, it } from 'vitest';
import type { AuditRecordInput } from '../../src/modules/audit/audit.types.js';
import { ConflictError, NotFoundError, ValidationError } from '../../src/shared/errors.js';
import { HEAD, trackContexts } from './helpers.js';

const contexts = trackContexts();
afterEach(() => contexts.cleanup());

function recording() {
  const entries: AuditRecordInput[] = [];
  return { entries, audit: { record: async (entry: AuditRecordInput) => void entries.push(entry) } };
}

describe('spaces', () => {
  it('creates an active space, trims the name and audits it', async () => {
    const { entries, audit } = recording();
    const { service, repository } = await contexts.create({ audit });

    const space = await service.catalog.createSpace({ name: '  Salón de usos múltiples ' }, HEAD);

    expect(space).toMatchObject({ name: 'Salón de usos múltiples', active: true, createdAt: '2026-10-05T15:00:00.000Z' });
    expect(typeof space.id).toBe('string');
    expect((await repository.read()).spaces).toEqual([space]);
    expect(entries).toEqual([{ actorId: HEAD, action: 'create', entityType: 'rental_space', entityId: space.id }]);
  });

  it.each([[{}], [{ name: '   ' }], [{ name: 'x'.repeat(81) }], [{ name: 5 }], [null], [[]]])('refuses an invalid body %j', async (body) => {
    const { service } = await contexts.create();
    await expect(service.catalog.createSpace(body, HEAD)).rejects.toBeInstanceOf(ValidationError);
  });

  it('keeps names unique ignoring case and accents, inactive ones included', async () => {
    const { service } = await contexts.create();
    const first = await service.catalog.createSpace({ name: 'Cancha Cubierta' }, HEAD);
    await expect(service.catalog.createSpace({ name: 'cancha cubierta' }, HEAD)).rejects.toBeInstanceOf(ConflictError);
    const quincho = await service.catalog.createSpace({ name: 'Quincho' }, HEAD);
    await service.catalog.deactivateSpace(first.id, HEAD);
    await expect(service.catalog.createSpace({ name: 'CÁNCHA cubierta' }, HEAD)).rejects.toBeInstanceOf(ConflictError);
    await expect(service.catalog.updateSpace(quincho.id, { name: 'Cancha Cubierta' }, HEAD)).rejects.toBeInstanceOf(ConflictError);
  });

  it('renames a space, audits the changed field names only, and allows saving its own name again', async () => {
    const { entries, audit } = recording();
    const { service } = await contexts.create({ audit });
    const space = await service.catalog.createSpace({ name: 'Salon' }, HEAD);

    const renamed = await service.catalog.updateSpace(space.id, { name: 'Salón' }, HEAD);

    expect(renamed).toEqual({ ...space, name: 'Salón' });
    expect(entries.at(-1)).toEqual({ actorId: HEAD, action: 'update', entityType: 'rental_space', entityId: space.id, changedFields: ['name'] });
    expect(JSON.stringify(entries)).not.toContain('Salón');
    await expect(service.catalog.updateSpace(space.id, { name: 'Salón' }, HEAD)).resolves.toMatchObject({ name: 'Salón' });
    await expect(service.catalog.updateSpace('missing', { name: 'Otro' }, HEAD)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('deactivates and reactivates, refusing a repeat, and lists by name', async () => {
    const { entries, audit } = recording();
    const { service } = await contexts.create({ audit });
    await service.catalog.createSpace({ name: 'Quincho' }, HEAD);
    const space = await service.catalog.createSpace({ name: 'Cancha' }, HEAD);

    expect((await service.catalog.deactivateSpace(space.id, HEAD)).active).toBe(false);
    await expect(service.catalog.deactivateSpace(space.id, HEAD)).rejects.toBeInstanceOf(ConflictError);
    expect((await service.catalog.reactivateSpace(space.id, HEAD)).active).toBe(true);
    await expect(service.catalog.reactivateSpace(space.id, HEAD)).rejects.toBeInstanceOf(ConflictError);
    await expect(service.catalog.deactivateSpace('missing', HEAD)).rejects.toBeInstanceOf(NotFoundError);

    expect((await service.catalog.listSpaces()).map((entry) => entry.name)).toEqual(['Cancha', 'Quincho']);
    expect(entries.map((entry) => entry.action)).toEqual(['create', 'create', 'deactivate', 'reactivate']);
  });
});

describe('tenants', () => {
  it('creates a tenant with optional contact and a tax id reduced to digits', async () => {
    const { entries, audit } = recording();
    const { service } = await contexts.create({ audit });

    const tenant = await service.catalog.createTenant({ name: ' Escuela Sol ', contact: ' 351 555 0000 ', taxId: '30-71234567-8' }, HEAD);

    expect(tenant).toMatchObject({ name: 'Escuela Sol', contact: '351 555 0000', taxId: '30712345678', active: true });
    expect(entries).toEqual([{ actorId: HEAD, action: 'create', entityType: 'rental_tenant', entityId: tenant.id }]);
    expect(JSON.stringify(entries)).not.toContain('30712345678');
  });

  it('leaves out a blank contact and tax id, and accepts a DNI', async () => {
    const { service } = await contexts.create();
    const bare = await service.catalog.createTenant({ name: 'Gimnasio', contact: '  ', taxId: '' }, HEAD);
    expect(bare).not.toHaveProperty('contact');
    expect(bare).not.toHaveProperty('taxId');
    expect((await service.catalog.createTenant({ name: 'Ana', taxId: '30.123.456' }, HEAD)).taxId).toBe('30123456');
  });

  it.each([[{}], [{ name: '' }], [{ name: 'A', taxId: '12' }], [{ name: 'A', taxId: 'abc' }], [{ name: 'A', taxId: '123456789012' }], [{ name: 'A', contact: 'x'.repeat(201) }], [{ name: 'A', contact: 3 }]])('refuses an invalid body %j', async (body) => {
    const { service } = await contexts.create();
    await expect(service.catalog.createTenant(body, HEAD)).rejects.toBeInstanceOf(ValidationError);
  });

  it('updates the whole record, clears what is left out, and audits the changed field names', async () => {
    const { entries, audit } = recording();
    const { service } = await contexts.create({ audit });
    const tenant = await service.catalog.createTenant({ name: 'Buffet', contact: '351 1', taxId: '20123456789' }, HEAD);

    const updated = await service.catalog.updateTenant(tenant.id, { name: 'Buffet Sol' }, HEAD);

    expect(updated).not.toHaveProperty('contact');
    expect(updated).not.toHaveProperty('taxId');
    expect(entries.at(-1)).toEqual({ actorId: HEAD, action: 'update', entityType: 'rental_tenant', entityId: tenant.id, changedFields: ['contact', 'name', 'taxId'] });
    await expect(service.catalog.updateTenant('missing', { name: 'X' }, HEAD)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('deactivates and reactivates', async () => {
    const { service } = await contexts.create();
    const tenant = await service.catalog.createTenant({ name: 'Buffet' }, HEAD);
    expect((await service.catalog.deactivateTenant(tenant.id, HEAD)).active).toBe(false);
    await expect(service.catalog.deactivateTenant(tenant.id, HEAD)).rejects.toBeInstanceOf(ConflictError);
    expect((await service.catalog.reactivateTenant(tenant.id, HEAD)).active).toBe(true);
    await expect(service.catalog.reactivateTenant(tenant.id, HEAD)).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('agreements', () => {
  it('creates an agreement between an active tenant and an active space and audits it', async () => {
    const { entries, audit } = recording();
    const { service, seed } = await contexts.create({ audit });
    const { space, tenant, agreement } = await seed();

    expect(agreement).toMatchObject({ tenantId: tenant.id, spaceId: space.id, monthlyAmount: 50000, active: true });
    expect(entries.at(-1)).toEqual({ actorId: HEAD, action: 'create', entityType: 'rental_agreement', entityId: agreement.id });
    expect(await service.catalog.listAgreements()).toEqual([agreement]);
  });

  it.each([[0], [-5], [10.5], ['5000'], [10_000_000_000], [undefined]])('refuses a monthly amount of %j', async (monthlyAmount) => {
    const { service, seed } = await contexts.create();
    const { tenant } = await seed();
    const other = await service.catalog.createSpace({ name: 'Quincho' }, HEAD);
    await expect(service.catalog.createAgreement({ tenantId: tenant.id, spaceId: other.id, monthlyAmount }, HEAD)).rejects.toMatchObject({ fieldErrors: { monthlyAmount: expect.any(String) } });
  });

  it('refuses an unknown tenant or space, and an inactive one', async () => {
    const { service, seed } = await contexts.create();
    const { space, tenant } = await seed();
    const other = await service.catalog.createSpace({ name: 'Quincho' }, HEAD);

    await expect(service.catalog.createAgreement({ tenantId: 'missing', spaceId: other.id, monthlyAmount: 1 }, HEAD)).rejects.toMatchObject({ fieldErrors: { tenantId: 'Unknown tenant' } });
    await expect(service.catalog.createAgreement({ tenantId: tenant.id, spaceId: 'missing', monthlyAmount: 1 }, HEAD)).rejects.toMatchObject({ fieldErrors: { spaceId: 'Unknown space' } });
    await service.catalog.deactivateSpace(other.id, HEAD);
    await expect(service.catalog.createAgreement({ tenantId: tenant.id, spaceId: other.id, monthlyAmount: 1 }, HEAD)).rejects.toBeInstanceOf(ConflictError);
    await service.catalog.deactivateTenant(tenant.id, HEAD);
    await expect(service.catalog.createAgreement({ tenantId: tenant.id, spaceId: space.id, monthlyAmount: 1 }, HEAD)).rejects.toBeInstanceOf(ConflictError);
  });

  it('allows one active agreement per tenant and space', async () => {
    const { service, seed } = await contexts.create();
    const { space, tenant, agreement } = await seed();

    await expect(service.catalog.createAgreement({ tenantId: tenant.id, spaceId: space.id, monthlyAmount: 1 }, HEAD)).rejects.toBeInstanceOf(ConflictError);
    await service.catalog.deactivateAgreement(agreement.id, HEAD);
    const next = await service.catalog.createAgreement({ tenantId: tenant.id, spaceId: space.id, monthlyAmount: 60000 }, HEAD);
    await expect(service.catalog.reactivateAgreement(agreement.id, HEAD)).rejects.toBeInstanceOf(ConflictError);
    await service.catalog.deactivateAgreement(next.id, HEAD);
    expect((await service.catalog.reactivateAgreement(agreement.id, HEAD)).active).toBe(true);
  });

  it('changes only the monthly amount, and audits that field', async () => {
    const { entries, audit } = recording();
    const { service, seed } = await contexts.create({ audit });
    const { agreement } = await seed();

    const updated = await service.catalog.updateAgreement(agreement.id, { monthlyAmount: 65000 }, HEAD);

    expect(updated).toEqual({ ...agreement, monthlyAmount: 65000 });
    expect(entries.at(-1)).toEqual({ actorId: HEAD, action: 'update', entityType: 'rental_agreement', entityId: agreement.id, changedFields: ['monthlyAmount'] });
    await expect(service.catalog.updateAgreement(agreement.id, { monthlyAmount: 0 }, HEAD)).rejects.toBeInstanceOf(ValidationError);
    await expect(service.catalog.updateAgreement('missing', { monthlyAmount: 1 }, HEAD)).rejects.toBeInstanceOf(NotFoundError);
  });
});
