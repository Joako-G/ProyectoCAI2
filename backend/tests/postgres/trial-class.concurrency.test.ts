import { afterEach, describe, expect, it } from 'vitest';
import { ConflictError } from '../../src/shared/errors.js';
import { ACTOR, basket, trackContexts, validBody } from '../trialclasses/helpers.js';

const contexts = trackContexts();
afterEach(() => contexts.cleanup());

describe('concurrent trial class charges (one lock per person and discipline)', () => {
  it('lets only up to the limit through when many charges for one DNI and discipline arrive together', async () => {
    const { service, repository } = await contexts.create({ disciplines: [{ ...basket, trialClassLimit: 2 }] });
    const attempt = (n: number) => service.charge({ ...validBody, requestId: `request-000${n}` }, ACTOR);
    const results = await Promise.allSettled([1, 2, 3, 4, 5, 6].map(attempt));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(2);
    const rejected = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    expect(rejected).toHaveLength(4);
    for (const { reason } of rejected) {
      expect(reason).toBeInstanceOf(ConflictError);
      expect((reason as Error).message).toBe('Trial class limit reached: 2 per person in this discipline');
    }
    expect(await repository.list()).toHaveLength(2);
  });

  it('does not make different people or disciplines wait for the limit of another', async () => {
    const { service, repository } = await contexts.create({ disciplines: [{ ...basket, trialClassLimit: 1 }, { ...basket, id: 'volley', name: 'Vóley', trialClassLimit: 1 }] });
    const results = await Promise.all([
      service.charge({ ...validBody, requestId: 'request-0001' }, ACTOR),
      service.charge({ ...validBody, dni: '40123456', requestId: 'request-0002' }, ACTOR),
      service.charge({ ...validBody, disciplineId: 'volley', requestId: 'request-0003' }, ACTOR),
    ]);
    expect(results.map((record) => record.receiptNumber).sort((a, b) => a - b)).toEqual([1, 2, 3]);
    expect(await repository.list()).toHaveLength(3);
  });

  it('keeps one trial class under the same request id sent at once', async () => {
    const { service, repository } = await contexts.create();
    const results = await Promise.all(Array.from({ length: 6 }, () => service.charge(validBody, ACTOR)));
    expect(new Set(results.map((record) => record.id)).size).toBe(1);
    expect(await repository.list()).toHaveLength(1);
  });

  it('answers a conflict to the second of two people sending the same request id at once', async () => {
    const { service, repository } = await contexts.create();
    const results = await Promise.allSettled([service.charge(validBody, ACTOR), service.charge({ ...validBody, dni: '40123456' }, ACTOR)]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')!;
    expect(rejected.reason).toBeInstanceOf(ConflictError);
    expect((rejected.reason as Error).message).toBe('Request id was already used for a different trial class');
    expect(await repository.list()).toHaveLength(1);
  });

  it('leaves no gap in the receipt numbers when some charges fail', async () => {
    const { service, repository } = await contexts.create({ disciplines: [{ ...basket, trialClassLimit: 1 }] });
    const people = ['30000001', '30000002', '30000003'];
    const results = await Promise.allSettled([
      ...people.map((dni, index) => service.charge({ ...validBody, dni, requestId: `request-a${index}` }, ACTOR)),
      ...people.map((dni, index) => service.charge({ ...validBody, dni, requestId: `request-b${index}` }, ACTOR)),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(3);
    expect((await repository.list()).map((record) => record.receiptNumber).sort((a, b) => a - b)).toEqual([1, 2, 3]);
  });

  it('annuls a trial class once when two annulments arrive together', async () => {
    const { service } = await contexts.create();
    const record = await service.charge(validBody, ACTOR);
    const results = await Promise.allSettled([service.annul(record.id, 'Mistake', ACTOR), service.annul(record.id, 'Mistake', ACTOR)]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')!;
    expect(rejected.reason).toBeInstanceOf(ConflictError);
  });
});
