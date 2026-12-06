import { afterEach, describe, expect, it } from 'vitest';
import type { ChargeConcept } from '../../src/modules/payments/charge.types.js';
import { ConflictError } from '../../src/shared/errors.js';
import { ACTOR, membership, trackContexts } from '../payments/payment.helpers.js';

const contexts = trackContexts();
afterEach(() => contexts.cleanup());

const social = (period: string): ChargeConcept => ({ kind: 'socialFee', period });
const members = ['member-a', 'member-b', 'member-c', 'member-d', 'member-e', 'member-f'];

async function createContext() {
  return contexts.create({
    members: members.map((id) => ({ id, status: 'active' as const })),
    memberships: members.map((id) => membership('basket', '2026-09-01', undefined, id)),
  });
}

describe('concurrent registrations (the paid-concept guard, one lock per member)', () => {
  it('lets one of two registrations of the same concept through and answers the other with a conflict', async () => {
    const { service, repository } = await createContext();
    const attempt = (requestId: string) => service.register('member-a', { concepts: [social('2026-10')], method: 'cash', requestId }, ACTOR);
    const results = await Promise.allSettled([attempt('request-0001'), attempt('request-0002')]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')!;
    expect(rejected.reason).toBeInstanceOf(ConflictError);
    expect((rejected.reason as Error).message).toBe('Already paid: socialFee:2026-10');
    expect(await repository.list()).toHaveLength(1);
  });

  it('lets one of many concurrent first-time registrations of a member through', async () => {
    const { service, repository } = await createContext();
    const attempt = (n: number) => service.register('member-a', { concepts: [{ kind: 'enrollment' }, social('2026-10')], method: 'cash', registration: {}, requestId: `request-000${n}` }, ACTOR);
    const results = await Promise.allSettled([1, 2, 3, 4].map(attempt));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected' && result.reason instanceof ConflictError)).toHaveLength(3);
    expect(await repository.list()).toHaveLength(1);
  });

  it('gives different members distinct, consecutive receipt numbers', async () => {
    const { service, repository } = await createContext();
    const payments = await Promise.all(members.map((id) => service.register(id, { concepts: [social('2026-10')], method: 'cash' }, ACTOR)));
    expect(payments.map((payment) => payment.receiptNumber).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await repository.list()).toHaveLength(6);
  });

  it('keeps one payment under the same request id sent at once for one member', async () => {
    const { service, repository } = await createContext();
    const input = { concepts: [social('2026-10')], method: 'cash' as const, requestId: 'request-0001' };
    const results = await Promise.all(Array.from({ length: 6 }, () => service.register('member-a', input, ACTOR)));
    expect(new Set(results.map((payment) => payment.id)).size).toBe(1);
    expect(await repository.list()).toHaveLength(1);
  });

  it('keeps one payment under the same request id sent at once for two members', async () => {
    const { service, repository } = await createContext();
    const attempt = (memberId: string) => service.register(memberId, { concepts: [social('2026-10')], method: 'cash', requestId: 'request-0001' }, ACTOR);
    const results = await Promise.allSettled([attempt('member-a'), attempt('member-b')]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')!;
    expect(rejected.reason).toBeInstanceOf(ConflictError);
    expect((rejected.reason as Error).message).toBe('Request id was already used for a different payment');
    expect(await repository.list()).toHaveLength(1);
  });

  it('leaves no gap in the receipt numbers when some registrations fail', async () => {
    const { service, repository } = await createContext();
    const results = await Promise.allSettled([
      ...members.map((id) => service.register(id, { concepts: [social('2026-10')], method: 'cash' }, ACTOR)),
      ...members.map((id) => service.register(id, { concepts: [social('2026-10')], method: 'cash' }, ACTOR)),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(6);
    expect((await repository.list()).map((payment) => payment.receiptNumber).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('annuls a payment once when two annulments arrive together', async () => {
    const { service } = await createContext();
    const payment = await service.register('member-a', { concepts: [social('2026-10')], method: 'cash' }, ACTOR);
    const results = await Promise.allSettled([service.annul(payment.id, 'Mistake', ACTOR), service.annul(payment.id, 'Mistake', ACTOR)]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')!;
    expect(rejected.reason).toBeInstanceOf(ConflictError);
  });
});
