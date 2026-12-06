import { afterEach, describe, expect, it } from 'vitest';
import { ConflictError } from '../../src/shared/errors.js';
import { ACTOR, chargeBody, HEAD, trackContexts } from '../rentals/helpers.js';

const contexts = trackContexts();
afterEach(() => contexts.cleanup());

const settled = (results: PromiseSettledResult<unknown>[]) => results.map((result) => result.status).sort();
const rejection = (results: PromiseSettledResult<unknown>[]) => (results.find((result): result is PromiseRejectedResult => result.status === 'rejected')!).reason as Error;

describe('concurrent rental charges (one lock per tenant, space and month)', () => {
  it('lets one of many charges for the same tenant, space and month through', async () => {
    const { service, repository, seed } = await contexts.create();
    const ids = await seed();
    const attempt = (n: number) => service.charges.charge(chargeBody({ tenantId: ids.tenant.id, spaceId: ids.space.id }, { requestId: `request-000${n}` }), ACTOR);
    const results = await Promise.allSettled([1, 2, 3, 4, 5, 6].map(attempt));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    for (const result of results.filter((entry): entry is PromiseRejectedResult => entry.status === 'rejected')) {
      expect(result.reason).toBeInstanceOf(ConflictError);
      expect((result.reason as Error).message).toBe('This month was already charged for this tenant and space');
    }
    expect((await repository.read()).charges).toHaveLength(1);
  });

  it('keeps one charge under the same request id sent at once', async () => {
    const { service, repository, seed } = await contexts.create();
    const ids = await seed();
    const results = await Promise.all(Array.from({ length: 6 }, () => service.charges.charge(chargeBody({ tenantId: ids.tenant.id, spaceId: ids.space.id }), ACTOR)));
    expect(new Set(results.map((charge) => charge.id)).size).toBe(1);
    expect((await repository.read()).charges).toHaveLength(1);
  });

  it('answers a conflict to the second of two months sharing a request id at once', async () => {
    const { service, repository, seed } = await contexts.create();
    const ids = await seed();
    const results = await Promise.allSettled([
      service.charges.charge(chargeBody({ tenantId: ids.tenant.id, spaceId: ids.space.id }, { period: '2026-09' }), ACTOR),
      service.charges.charge(chargeBody({ tenantId: ids.tenant.id, spaceId: ids.space.id }, { period: '2026-10' }), ACTOR),
    ]);
    expect(settled(results)).toEqual(['fulfilled', 'rejected']);
    expect(rejection(results)).toBeInstanceOf(ConflictError);
    expect(rejection(results).message).toBe('Request id was already used for a different rental charge');
    expect((await repository.read()).charges).toHaveLength(1);
  });

  it('gives different months distinct, consecutive receipt numbers', async () => {
    const { service, repository, seed } = await contexts.create();
    const ids = await seed();
    const periods = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
    const charges = await Promise.all(periods.map((period) => service.charges.charge(chargeBody({ tenantId: ids.tenant.id, spaceId: ids.space.id }, { period, requestId: `request-${period}` }), ACTOR)));
    expect(charges.map((charge) => charge.receiptNumber).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    expect((await repository.read()).charges).toHaveLength(6);
  });

  it('leaves no gap in the receipt numbers when some charges fail', async () => {
    const { service, repository, seed } = await contexts.create();
    const ids = await seed();
    const periods = ['2026-08', '2026-09', '2026-10'];
    const results = await Promise.allSettled([
      ...periods.map((period) => service.charges.charge(chargeBody({ tenantId: ids.tenant.id, spaceId: ids.space.id }, { period, requestId: `request-a${period}` }), ACTOR)),
      ...periods.map((period) => service.charges.charge(chargeBody({ tenantId: ids.tenant.id, spaceId: ids.space.id }, { period, requestId: `request-b${period}` }), ACTOR)),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(3);
    expect((await repository.read()).charges.map((charge) => charge.receiptNumber).sort((a, b) => a - b)).toEqual([1, 2, 3]);
  });

  it('annuls a charge once when two annulments arrive together', async () => {
    const { service, seed } = await contexts.create();
    const ids = await seed();
    const charge = await service.charges.charge(chargeBody({ tenantId: ids.tenant.id, spaceId: ids.space.id }), ACTOR);
    const results = await Promise.allSettled([service.charges.annul(charge.id, 'Mistake', HEAD), service.charges.annul(charge.id, 'Mistake', HEAD)]);
    expect(settled(results)).toEqual(['fulfilled', 'rejected']);
    expect(rejection(results)).toBeInstanceOf(ConflictError);
  });
});

describe('concurrent catalog changes (constraints, not locks)', () => {
  it('creates one space when two with the same name arrive together', async () => {
    const { service } = await contexts.create();
    const results = await Promise.allSettled([service.catalog.createSpace({ name: 'Quincho' }, HEAD), service.catalog.createSpace({ name: 'QUINCHO' }, HEAD)]);
    expect(settled(results)).toEqual(['fulfilled', 'rejected']);
    expect(rejection(results)).toBeInstanceOf(ConflictError);
    expect(rejection(results).message).toBe('A space with this name already exists');
  });

  it('creates one active agreement when two for the same tenant and space arrive together', async () => {
    const { service } = await contexts.create();
    const space = await service.catalog.createSpace({ name: 'Salón' }, HEAD);
    const tenant = await service.catalog.createTenant({ name: 'Buffet Sol' }, HEAD);
    const create = () => service.catalog.createAgreement({ tenantId: tenant.id, spaceId: space.id, monthlyAmount: 50000 }, HEAD);
    const results = await Promise.allSettled([create(), create(), create()]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(rejection(results)).toBeInstanceOf(ConflictError);
    expect(rejection(results).message).toBe('This tenant already has an active agreement for this space');
  });

  it('does not charge a tenant that is deactivated while the charge is running', async () => {
    const { service, repository, seed } = await contexts.create();
    const ids = await seed();
    const results = await Promise.allSettled([
      service.catalog.deactivateTenant(ids.tenant.id, HEAD),
      service.charges.charge(chargeBody({ tenantId: ids.tenant.id, spaceId: ids.space.id }), ACTOR),
    ]);
    const data = await repository.read();
    // Either the charge ran first (the tenant was active, then deactivated) or it was refused: never a charge for an inactive tenant after the fact.
    expect(data.tenants[0]!.active).toBe(false);
    if (results[1]!.status === 'rejected') {
      expect(data.charges).toHaveLength(0);
      expect((results[1] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
    } else {
      expect(data.charges).toHaveLength(1);
    }
  });
});
