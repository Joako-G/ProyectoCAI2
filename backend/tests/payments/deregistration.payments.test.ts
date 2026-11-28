import { afterEach, describe, expect, it } from 'vitest';
import type { ChargeConcept } from '../../src/modules/payments/charge.types.js';
import type { Payment } from '../../src/modules/payments/payment.types.js';
import { ValidationError } from '../../src/shared/errors.js';
import { ACTOR, MEMBER_ID, createTestContext, membership } from './payment.helpers.js';

/** 2026-11-28: September and October are past, November is due since the 11th. */
const NOW = () => new Date('2026-11-28T15:00:00Z');
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

async function context() {
  const created = await createTestContext({ now: NOW, memberships: [membership('basket', '2026-09-01')], withDeregistrations: true });
  cleanups.push(created.cleanup);
  return { ...created, deregistrations: created.deregistrations! };
}

const monthConcepts = (period: string): ChargeConcept[] => [
  { kind: 'socialFee', period },
  { kind: 'activityFee', period, disciplineId: 'basket' },
];

async function payMonth(service: Awaited<ReturnType<typeof context>>['service'], period: string) {
  return service.register(MEMBER_ID, { method: 'cash', concepts: monthConcepts(period) }, ACTOR);
}

describe('a member whose debt is frozen at deregistration', () => {
  it('is derived exactly as before until the evaluation runs', async () => {
    const { service } = await context();
    const account = await service.account(MEMBER_ID);
    expect(account.standing).toBe('deregistered');
    expect(account.owed.map((entry) => entry.period)).toEqual(['2026-09', '2026-10', '2026-11']);
  });

  it('owes only the months up to deregistration once the record exists', async () => {
    const { service, deregistrations } = await context();
    await deregistrations.evaluate();
    const account = await service.account(MEMBER_ID);
    expect(account.standing).toBe('deregistered');
    expect(account.owed.map((entry) => entry.period)).toEqual(['2026-09', '2026-10']);
    expect(account.unpaidPeriodCount).toBe(2);
  });

  it('stays deregistered after paying one old month, and after paying them all, owing nothing new', async () => {
    const { service, deregistrations } = await context();
    await deregistrations.evaluate();

    await payMonth(service, '2026-09');
    const afterOne = await service.account(MEMBER_ID);
    expect(afterOne.standing).toBe('deregistered');
    expect(afterOne.owed.map((entry) => entry.period)).toEqual(['2026-10']);

    await payMonth(service, '2026-10');
    const afterAll = await service.account(MEMBER_ID);
    expect(afterAll.standing).toBe('deregistered');
    expect(afterAll.owed).toEqual([]);
    expect(afterAll.unpaidPeriodCount).toBe(0);
    expect(afterAll.advance).toBeUndefined();
  });

  it('cannot pay a month after the freeze, neither previewing nor registering it', async () => {
    const { service, deregistrations } = await context();
    await deregistrations.evaluate();
    await payMonth(service, '2026-09');
    await payMonth(service, '2026-10');
    await expect(service.preview(MEMBER_ID, monthConcepts('2026-11'))).rejects.toBeInstanceOf(ValidationError);
    await expect(payMonth(service, '2026-11')).rejects.toBeInstanceOf(ValidationError);
    await expect(payMonth(service, '2026-12')).rejects.toBeInstanceOf(ValidationError);
  });

  it('is recorded before a payment is registered, so paying one old month cannot escape the freeze', async () => {
    const { service, deregistrations } = await context();
    // No evaluation has run: three months are unpaid and the member is deregistered by the derived rule.
    await payMonth(service, '2026-09');
    expect(await deregistrations.list()).toMatchObject([{ memberId: MEMBER_ID, deregisteredOn: '2026-10-11', frozenThrough: '2026-10' }]);
    const account = await service.account(MEMBER_ID);
    expect(account.standing).toBe('deregistered');
    expect(account.owed.map((entry) => entry.period)).toEqual(['2026-10']);
  });

  it('keeps the freeze when a payment made before deregistration is annulled afterwards', async () => {
    const { service, deregistrations, repository } = await context();
    // September was paid on time; October is due on 10-11 (1 month) and November on 11-11 (2 months): deregistered then.
    const september: Payment = {
      id: 'pay-sep',
      receiptNumber: 1,
      memberId: MEMBER_ID,
      method: 'cash',
      paymentDate: '2026-09-05',
      lines: [
        { kind: 'socialFee', period: '2026-09', amount: 20000 },
        { kind: 'activityFee', period: '2026-09', disciplineId: 'basket', amount: 20000 },
      ],
      total: 40000,
      createdBy: ACTOR,
      createdAt: '2026-09-05T12:00:00.000Z',
    };
    await repository.mutate((payments) => ({ payments: [...payments, september], result: undefined }));
    await deregistrations.evaluate();
    expect(await deregistrations.list()).toMatchObject([{ deregisteredOn: '2026-11-11', frozenThrough: '2026-11' }]);

    await service.annul('pay-sep', 'entered by mistake', ACTOR);
    const account = await service.account(MEMBER_ID);
    expect(account.standing).toBe('deregistered');
    expect(account.owed.map((entry) => entry.period)).toEqual(['2026-09', '2026-10', '2026-11']);
    expect((await deregistrations.list())).toHaveLength(1);
  });
});
