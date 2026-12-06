import { describe, expect, it } from 'vitest';
import type { TrialClassRepository } from '../../src/modules/trialclasses/trial-class.repository.js';
import type { TrialClass } from '../../src/modules/trialclasses/trial-class.types.js';
import { ConflictError } from '../../src/shared/errors.js';

export const trialClass = (overrides: Partial<TrialClass> = {}): TrialClass => ({
  id: 't1',
  receiptNumber: 1,
  requestId: 'request-0001',
  dni: '30123456',
  firstName: 'Nora',
  lastName: 'Díaz',
  disciplineId: 'basket',
  disciplineName: 'Básquet',
  teacherId: 'teacher-1',
  teacherName: 'Marcos',
  amount: 3000,
  method: 'cash',
  date: '2026-10-05',
  createdBy: 'u1',
  createdAt: '2026-10-05T15:00:00.000Z',
  ...overrides,
});

const annulment = { reason: 'Mistake', by: 'user-head', at: '2026-10-06T10:00:00.000Z' };

/** Writes trial classes through the repository's own transaction, as the service does. */
export async function store(repository: TrialClassRepository, ...records: TrialClass[]): Promise<void> {
  await repository.inTransaction(async (tx) => {
    for (const record of records) await tx.insert(record);
  });
}

/** The behavior every TrialClassRepository must have. `repository` returns one over the shared storage. */
export function trialClassContract(repository: () => TrialClassRepository): void {
  describe('listing', () => {
    it('answers no trial classes when nothing was written', async () => {
      expect(await repository().list()).toEqual([]);
    });

    it('answers every field as written, the club date as text, in the order they were stored', async () => {
      const full = trialClass({ id: 'b', receiptNumber: 7, teacherId: null, method: 'qr', date: '2026-02-01', createdAt: '2026-02-01T03:04:05.678Z', annulment });
      const plain = trialClass({ id: 'a', receiptNumber: 3, requestId: 'request-0002' });
      await store(repository(), full, plain);
      expect(await repository().list()).toEqual([full, plain]);
    });

    it('leaves out the annulment of a trial class that has none', async () => {
      await store(repository(), trialClass());
      expect(Object.keys((await repository().list())[0]!)).not.toContain('annulment');
    });
  });

  describe('inside a transaction', () => {
    it('finds a live trial class by its request id, ignoring an annulled one', async () => {
      await store(repository(), trialClass({ annulment }), trialClass({ id: 't2', receiptNumber: 2, requestId: 'request-0002' }));
      expect(await repository().inTransaction((tx) => tx.findByRequestId('request-0001'))).toBeUndefined();
      expect(await repository().inTransaction((tx) => tx.findByRequestId('request-0002'))).toMatchObject({ id: 't2' });
    });

    it('counts the live trial classes of one person in one discipline', async () => {
      await store(
        repository(),
        trialClass(),
        trialClass({ id: 't2', receiptNumber: 2, requestId: 'request-0002', annulment }),
        trialClass({ id: 't3', receiptNumber: 3, requestId: 'request-0003', disciplineId: 'volley' }),
        trialClass({ id: 't4', receiptNumber: 4, requestId: 'request-0004', dni: '99999999' }),
      );
      expect(await repository().inTransaction((tx) => tx.countLive('30123456', 'basket'))).toBe(1);
      expect(await repository().inTransaction((tx) => tx.countLive('30123456', 'volley'))).toBe(1);
      expect(await repository().inTransaction((tx) => tx.countLive('11111111', 'basket'))).toBe(0);
    });

    it('takes consecutive receipt numbers from the shared counter', async () => {
      const numbers = await repository().inTransaction(async (tx) => [await tx.nextReceiptNumber(), await tx.nextReceiptNumber()]);
      expect(numbers).toEqual([1, 2]);
    });

    it('rolls back everything, receipt number included, when the work fails', async () => {
      await expect(repository().inTransaction(async (tx) => {
        await tx.insert(trialClass({ receiptNumber: await tx.nextReceiptNumber() }));
        throw new Error('boom');
      })).rejects.toThrow('boom');
      expect(await repository().list()).toEqual([]);
      expect(await repository().inTransaction((tx) => tx.nextReceiptNumber())).toBe(1);
    });

    it('annuls a trial class and keeps its receipt number', async () => {
      await store(repository(), trialClass());
      const annulled = await repository().inTransaction(async (tx) => {
        expect(await tx.lockForAnnulment('t1')).toMatchObject({ id: 't1' });
        return tx.annul('t1', annulment);
      });
      expect(annulled).toEqual(trialClass({ annulment }));
      expect(await repository().list()).toEqual([trialClass({ annulment })]);
    });

    it('answers undefined when the trial class to annul does not exist', async () => {
      expect(await repository().inTransaction((tx) => tx.lockForAnnulment('missing'))).toBeUndefined();
    });
  });

  describe('constraints', () => {
    it('refuses a repeated receipt number', async () => {
      await store(repository(), trialClass());
      await expect(store(repository(), trialClass({ id: 't2', requestId: 'request-0002' }))).rejects.toThrow();
    });

    it('refuses a second live trial class with the same request id, with a conflict', async () => {
      await store(repository(), trialClass());
      await expect(store(repository(), trialClass({ id: 't2', receiptNumber: 2 }))).rejects.toBeInstanceOf(ConflictError);
    });

    it('lets a request id be used again once its trial class was annulled', async () => {
      await store(repository(), trialClass({ annulment }), trialClass({ id: 't2', receiptNumber: 2 }));
      expect(await repository().list()).toHaveLength(2);
    });
  });
}
