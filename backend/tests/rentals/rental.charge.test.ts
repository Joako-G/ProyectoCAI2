import { afterEach, describe, expect, it } from 'vitest';
import type { AuditRecordInput } from '../../src/modules/audit/audit.types.js';
import { ConflictError, NotFoundError, ValidationError } from '../../src/shared/errors.js';
import { ACTOR as PAYMENT_ACTOR, MEMBER_ID } from '../payments/payment.helpers.js';
import { ACTOR, chargeBody, HEAD, trackContexts } from './helpers.js';

const contexts = trackContexts();
afterEach(() => contexts.cleanup());

function recording() {
  const entries: AuditRecordInput[] = [];
  return { entries, audit: { record: async (entry: AuditRecordInput) => void entries.push(entry) } };
}

describe('charge', () => {
  it('stores one charge with snapshot names, the agreement amount, the club date and the first receipt number', async () => {
    const { service, repository, seed } = await contexts.create();
    const { space, tenant, agreement } = await seed();

    const created = await service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }), ACTOR);

    expect(created).toMatchObject({
      receiptNumber: 1,
      requestId: 'request-0001',
      tenantId: tenant.id,
      tenantName: 'Buffet Sol',
      spaceId: space.id,
      spaceName: 'Salón',
      agreementId: agreement.id,
      period: '2026-10',
      amount: 50000,
      method: 'cash',
      date: '2026-10-05',
      createdBy: ACTOR,
      createdAt: '2026-10-05T15:00:00.000Z',
    });
    expect(created).not.toHaveProperty('annulment');
    expect(created).not.toHaveProperty('transferReference');
    expect((await repository.read()).charges).toEqual([created]);
  });

  it('lets the amount be corrected, and keeps the agreement link', async () => {
    const { service, seed } = await contexts.create();
    const { space, tenant, agreement } = await seed();

    const created = await service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }, { amount: 42000 }), ACTOR);

    expect(created).toMatchObject({ amount: 42000, agreementId: agreement.id });
  });

  it('requires an amount when there is no active agreement, and stores no agreement id', async () => {
    const { service, seed } = await contexts.create();
    const { space, tenant, agreement } = await seed();
    await service.catalog.deactivateAgreement(agreement.id, HEAD);

    await expect(service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }), ACTOR)).rejects.toMatchObject({ fieldErrors: { amount: expect.any(String) } });
    const created = await service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }, { amount: 30000 }), ACTOR);
    expect(created).toMatchObject({ amount: 30000, agreementId: null });
  });

  it('keeps old charges unchanged when the agreement, the tenant or the space change later', async () => {
    const { service, seed } = await contexts.create();
    const { space, tenant, agreement } = await seed();
    const created = await service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }), ACTOR);

    await service.catalog.updateAgreement(agreement.id, { monthlyAmount: 99000 }, HEAD);
    await service.catalog.updateTenant(tenant.id, { name: 'Otro nombre' }, HEAD);
    await service.catalog.updateSpace(space.id, { name: 'Otro salón' }, HEAD);

    expect(await service.charges.getById(created.id)).toEqual(created);
  });

  it.each([[0], [-1], [12.5], ['5000'], [10_000_000_000]])('refuses an amount of %j', async (amount) => {
    const { service, seed } = await contexts.create();
    const { space, tenant } = await seed();
    await expect(service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }, { amount }), ACTOR)).rejects.toMatchObject({ fieldErrors: { amount: expect.any(String) } });
  });

  it('reports every invalid field at once', async () => {
    const { service } = await contexts.create();
    await expect(service.charges.charge({ method: 'bitcoin', period: '2026-13' }, ACTOR)).rejects.toMatchObject({
      fieldErrors: { tenantId: expect.any(String), spaceId: expect.any(String), period: expect.any(String), method: expect.any(String), requestId: expect.any(String) },
    });
    await expect(service.charges.charge(null, ACTOR)).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuses an unknown tenant or space, and an inactive one, writing nothing', async () => {
    const { service, repository, seed } = await contexts.create();
    const { space, tenant } = await seed();
    const ids = { tenantId: tenant.id, spaceId: space.id };

    await expect(service.charges.charge(chargeBody({ ...ids, tenantId: 'missing' }), ACTOR)).rejects.toMatchObject({ fieldErrors: { tenantId: 'Unknown tenant' } });
    await expect(service.charges.charge(chargeBody({ ...ids, spaceId: 'missing' }), ACTOR)).rejects.toMatchObject({ fieldErrors: { spaceId: 'Unknown space' } });
    await service.catalog.deactivateTenant(tenant.id, HEAD);
    await expect(service.charges.charge(chargeBody(ids), ACTOR)).rejects.toBeInstanceOf(ConflictError);
    await service.catalog.reactivateTenant(tenant.id, HEAD);
    await service.catalog.deactivateSpace(space.id, HEAD);
    await expect(service.charges.charge(chargeBody(ids), ACTOR)).rejects.toBeInstanceOf(ConflictError);
    expect((await repository.read()).charges).toEqual([]);
  });

  it('accepts a period from 12 months back to 3 months ahead of the club month, and no other', async () => {
    const { service, seed } = await contexts.create();
    const { space, tenant } = await seed();
    const ids = { tenantId: tenant.id, spaceId: space.id };
    let count = 0;
    const at = (period: string) => service.charges.charge(chargeBody(ids, { period, requestId: `request-${String(++count).padStart(4, '0')}` }), ACTOR);

    await expect(at('2025-10')).resolves.toMatchObject({ period: '2025-10' });
    await expect(at('2027-01')).resolves.toMatchObject({ period: '2027-01' });
    await expect(at('2025-09')).rejects.toMatchObject({ fieldErrors: { period: expect.any(String) } });
    await expect(at('2027-02')).rejects.toMatchObject({ fieldErrors: { period: expect.any(String) } });
    for (const bad of ['2026-00', '2026-13', '2026-1', '26-10', '2026-10-05', 'octubre', 7]) {
      await expect(at(bad as string)).rejects.toMatchObject({ fieldErrors: { period: expect.any(String) } });
    }
  });

  describe('bank transfer details', () => {
    it('stores the reference and the date of a transfer', async () => {
      const { service, seed } = await contexts.create();
      const { space, tenant } = await seed();

      const created = await service.charges.charge(
        chargeBody({ tenantId: tenant.id, spaceId: space.id }, { method: 'transfer', transferReference: '  Op 12345 ', transferDate: '2026-10-04' }),
        ACTOR,
      );

      expect(created).toMatchObject({ method: 'transfer', transferReference: 'Op 12345', transferDate: '2026-10-04' });
    });

    it('allows a transfer without either detail', async () => {
      const { service, seed } = await contexts.create();
      const { space, tenant } = await seed();
      const created = await service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }, { method: 'transfer', transferReference: ' ' }), ACTOR);
      expect(created).not.toHaveProperty('transferReference');
      expect(created).not.toHaveProperty('transferDate');
    });

    it.each([['cash'], ['debit'], ['qr']])('refuses transfer details on a %s charge', async (method) => {
      const { service, seed } = await contexts.create();
      const { space, tenant } = await seed();
      const ids = { tenantId: tenant.id, spaceId: space.id };
      await expect(service.charges.charge(chargeBody(ids, { method, transferReference: 'Op 1' }), ACTOR)).rejects.toMatchObject({ fieldErrors: { transferReference: expect.any(String) } });
      await expect(service.charges.charge(chargeBody(ids, { method, transferDate: '2026-10-04' }), ACTOR)).rejects.toMatchObject({ fieldErrors: { transferDate: expect.any(String) } });
    });

    it.each([['2026-02-30'], ['04/10/2026'], ['2026-10-06'], [20261004]])('refuses a transfer date of %j', async (transferDate) => {
      const { service, seed } = await contexts.create();
      const { space, tenant } = await seed();
      await expect(
        service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }, { method: 'transfer', transferDate }), ACTOR),
      ).rejects.toMatchObject({ fieldErrors: { transferDate: expect.any(String) } });
    });

    it('accepts today as the transfer date and refuses a reference that is too long', async () => {
      const { service, seed } = await contexts.create();
      const { space, tenant } = await seed();
      const ids = { tenantId: tenant.id, spaceId: space.id };
      await expect(service.charges.charge(chargeBody(ids, { method: 'transfer', transferDate: '2026-10-05' }), ACTOR)).resolves.toMatchObject({ transferDate: '2026-10-05' });
      await expect(
        service.charges.charge(chargeBody(ids, { period: '2026-11', requestId: 'request-0002', method: 'transfer', transferReference: 'x'.repeat(101) }), ACTOR),
      ).rejects.toMatchObject({ fieldErrors: { transferReference: expect.any(String) } });
    });
  });

  describe('one receipt per tenant, space and month', () => {
    it('refuses a second charge for the same tenant, space and period, and writes nothing', async () => {
      const { service, repository, seed } = await contexts.create();
      const { space, tenant } = await seed();
      const ids = { tenantId: tenant.id, spaceId: space.id };
      await service.charges.charge(chargeBody(ids), ACTOR);

      await expect(service.charges.charge(chargeBody(ids, { requestId: 'request-0002' }), ACTOR)).rejects.toBeInstanceOf(ConflictError);
      expect((await repository.read()).charges).toHaveLength(1);
    });

    it('allows another month, another space and another tenant', async () => {
      const { service, seed } = await contexts.create();
      const { space, tenant } = await seed();
      const other = await service.catalog.createSpace({ name: 'Quincho' }, HEAD);
      const buffet = await service.catalog.createTenant({ name: 'Escuela' }, HEAD);
      const ids = { tenantId: tenant.id, spaceId: space.id };
      await service.charges.charge(chargeBody(ids), ACTOR);

      await expect(service.charges.charge(chargeBody(ids, { period: '2026-11', requestId: 'request-0002' }), ACTOR)).resolves.toMatchObject({ receiptNumber: 2 });
      await expect(service.charges.charge(chargeBody({ ...ids, spaceId: other.id }, { amount: 1000, requestId: 'request-0003' }), ACTOR)).resolves.toMatchObject({ receiptNumber: 3 });
      await expect(service.charges.charge(chargeBody({ tenantId: buffet.id, spaceId: space.id }, { amount: 1000, requestId: 'request-0004' }), ACTOR)).resolves.toMatchObject({ receiptNumber: 4 });
    });

    it('does not count an annulled charge, and keeps its receipt number', async () => {
      const { service, seed } = await contexts.create();
      const { space, tenant } = await seed();
      const ids = { tenantId: tenant.id, spaceId: space.id };
      const first = await service.charges.charge(chargeBody(ids), ACTOR);
      await service.charges.annul(first.id, 'Error de carga', HEAD);

      const again = await service.charges.charge(chargeBody(ids, { requestId: 'request-0002' }), ACTOR);

      expect(again.receiptNumber).toBe(2);
    });
  });

  describe('idempotency', () => {
    it('answers a repeated request with the stored charge, writes nothing and audits nothing more', async () => {
      const { entries, audit } = recording();
      const { service, repository, seed } = await contexts.create({ audit });
      const { space, tenant } = await seed();
      const body = chargeBody({ tenantId: tenant.id, spaceId: space.id }, { method: 'transfer', transferReference: 'Op 1' });
      const first = await service.charges.charge(body, ACTOR);
      const recorded = entries.length;

      expect(await service.charges.charge(body, ACTOR)).toEqual(first);
      expect((await repository.read()).charges).toHaveLength(1);
      expect(entries).toHaveLength(recorded);
    });

    it('still answers a replay after the month is taken, and after the space was closed', async () => {
      const { service, seed } = await contexts.create();
      const { space, tenant } = await seed();
      const body = chargeBody({ tenantId: tenant.id, spaceId: space.id });
      const first = await service.charges.charge(body, ACTOR);
      await service.catalog.deactivateSpace(space.id, HEAD);

      expect(await service.charges.charge(body, ACTOR)).toEqual(first);
    });

    it('refuses the same request id with another body', async () => {
      const { service, seed } = await contexts.create();
      const { space, tenant } = await seed();
      const ids = { tenantId: tenant.id, spaceId: space.id };
      await service.charges.charge(chargeBody(ids), ACTOR);

      await expect(service.charges.charge(chargeBody(ids, { period: '2026-11' }), ACTOR)).rejects.toBeInstanceOf(ConflictError);
      await expect(service.charges.charge(chargeBody(ids, { method: 'debit' }), ACTOR)).rejects.toBeInstanceOf(ConflictError);
      await expect(service.charges.charge(chargeBody(ids, { amount: 1 }), ACTOR)).rejects.toBeInstanceOf(ConflictError);
    });

    it('stores one charge when the same request arrives twice at the same time', async () => {
      const { service, repository, seed } = await contexts.create();
      const { space, tenant } = await seed();
      const body = chargeBody({ tenantId: tenant.id, spaceId: space.id });

      const [a, b] = await Promise.all([service.charges.charge(body, ACTOR), service.charges.charge(body, ACTOR)]);

      expect(a).toEqual(b);
      expect((await repository.read()).charges).toHaveLength(1);
    });
  });

  it('audits the charge by id only, with no names, amounts or references', async () => {
    const { entries, audit } = recording();
    const { service, seed } = await contexts.create({ audit });
    const { space, tenant } = await seed();

    const created = await service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }, { method: 'transfer', transferReference: 'Op 98765' }), ACTOR);

    expect(entries.at(-1)).toEqual({ actorId: ACTOR, action: 'create', entityType: 'rental', entityId: created.id });
    expect(JSON.stringify(entries)).not.toMatch(/Buffet|98765|20123456789/);
  });

  it('rejects a missing actor', async () => {
    const { service, seed } = await contexts.create();
    const { space, tenant } = await seed();
    await expect(service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }), ' ')).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('list and get', () => {
  it('lists newest first and filters by tenant, space and period, annulled ones included', async () => {
    const { service, seed } = await contexts.create();
    const { space, tenant } = await seed();
    const other = await service.catalog.createSpace({ name: 'Quincho' }, HEAD);
    const ids = { tenantId: tenant.id, spaceId: space.id };
    const a = await service.charges.charge(chargeBody(ids, { period: '2026-09', requestId: 'request-0001' }), ACTOR);
    const b = await service.charges.charge(chargeBody({ ...ids, spaceId: other.id }, { amount: 1000, requestId: 'request-0002' }), ACTOR);
    const c = await service.charges.charge(chargeBody(ids, { requestId: 'request-0003' }), ACTOR);
    await service.charges.annul(a.id, 'Motivo', HEAD);

    expect((await service.charges.list()).map((entry) => entry.id)).toEqual([c.id, b.id, a.id]);
    expect((await service.charges.list({ spaceId: other.id })).map((entry) => entry.id)).toEqual([b.id]);
    expect((await service.charges.list({ tenantId: tenant.id, period: '2026-09' })).map((entry) => entry.id)).toEqual([a.id]);
    expect(await service.charges.list({ tenantId: 'missing' })).toEqual([]);
    await expect(service.charges.list({ period: '2026-13' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('gets one charge or answers not found', async () => {
    const { service, seed } = await contexts.create();
    const { space, tenant } = await seed();
    const created = await service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }), ACTOR);
    expect(await service.charges.getById(created.id)).toEqual(created);
    await expect(service.charges.getById('missing')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('shared receipt series', () => {
  it('interleaves payments, trial classes and rentals without a gap or a repeated number', async () => {
    const { service, payments, trialClasses, seed } = await contexts.create();
    const { space, tenant } = await seed();
    const register = (period: string) => payments.service.register(MEMBER_ID, { concepts: [{ kind: 'socialFee', period }], method: 'cash' }, PAYMENT_ACTOR);
    const rent = (period: string, requestId: string) => service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }, { period, requestId }), ACTOR);
    const trial = (requestId: string) => trialClasses.charge({ dni: '30123456', firstName: 'Nora', lastName: 'Díaz', disciplineId: 'basket', method: 'cash', requestId }, ACTOR);

    const numbers = [
      (await rent('2026-08', 'request-0001')).receiptNumber,
      (await register('2026-10')).receiptNumber,
      (await trial('request-0002')).receiptNumber,
      (await rent('2026-09', 'request-0003')).receiptNumber,
      (await register('2026-09')).receiptNumber,
    ];

    expect(numbers).toEqual([1, 2, 3, 4, 5]);
  });

  it('never repeats a number when all three are written at the same time', async () => {
    const { service, payments, trialClasses, repository, seed } = await contexts.create();
    const { space, tenant } = await seed();
    const periods = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];

    await Promise.all([
      ...periods.map((period) => payments.service.register(MEMBER_ID, { concepts: [{ kind: 'socialFee', period }], method: 'cash' }, PAYMENT_ACTOR)),
      ...[1, 2, 3, 4, 5, 6].map((n) => service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }, { period: `2026-0${n}`, requestId: `request-r00${n}` }), ACTOR)),
      ...[1, 2, 3, 4, 5, 6].map((n) => trialClasses.charge({ dni: `3000000${n}`, firstName: 'Nora', lastName: 'Díaz', disciplineId: 'basket', method: 'cash', requestId: `request-t00${n}` }, ACTOR)),
    ]);

    const numbers = [
      ...(await payments.repository.list()),
      ...(await trialClasses.list()),
      ...(await repository.read()).charges,
    ].map((record) => record.receiptNumber).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 18 }, (_, index) => index + 1));
  });

  it('keeps allocating after a failed charge', async () => {
    const { service, seed } = await contexts.create();
    const { space, tenant } = await seed();
    await expect(service.charges.charge(chargeBody({ tenantId: 'missing', spaceId: space.id }), ACTOR)).rejects.toBeDefined();
    expect((await service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }), ACTOR)).receiptNumber).toBe(1);
  });

  it('takes the number after the payments already issued', async () => {
    const { service, payments, seed } = await contexts.create();
    const { space, tenant } = await seed();
    await payments.service.register(MEMBER_ID, { concepts: [{ kind: 'socialFee', period: '2026-10' }], method: 'cash' }, PAYMENT_ACTOR);
    expect((await service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }), ACTOR)).receiptNumber).toBe(2);
  });
});

describe('annul', () => {
  it('records the reason, the user and the instant, keeps the record and audits it without the reason', async () => {
    const { entries, audit } = recording();
    const { service, repository, seed } = await contexts.create({ audit });
    const { space, tenant } = await seed();
    const created = await service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }), ACTOR);

    const annulled = await service.charges.annul(created.id, '  Cobro duplicado ', HEAD);

    expect(annulled).toEqual({ ...created, annulment: { reason: 'Cobro duplicado', by: HEAD, at: '2026-10-05T15:00:00.000Z' } });
    expect((await repository.read()).charges).toEqual([annulled]);
    expect(entries.at(-1)).toEqual({ actorId: HEAD, action: 'annul', entityType: 'rental', entityId: created.id });
    expect(JSON.stringify(entries)).not.toContain('Cobro duplicado');
  });

  it('requires a bounded reason, refuses a second annulment and an unknown charge', async () => {
    const { service, seed } = await contexts.create();
    const { space, tenant } = await seed();
    const created = await service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }), ACTOR);

    await expect(service.charges.annul(created.id, '  ', HEAD)).rejects.toBeInstanceOf(ValidationError);
    await expect(service.charges.annul(created.id, undefined, HEAD)).rejects.toBeInstanceOf(ValidationError);
    await expect(service.charges.annul(created.id, 'x'.repeat(501), HEAD)).rejects.toBeInstanceOf(ValidationError);
    await service.charges.annul(created.id, 'Motivo', HEAD);
    await expect(service.charges.annul(created.id, 'Otra vez', HEAD)).rejects.toBeInstanceOf(ConflictError);
    await expect(service.charges.annul('missing', 'Motivo', HEAD)).rejects.toBeInstanceOf(NotFoundError);
  });
});
