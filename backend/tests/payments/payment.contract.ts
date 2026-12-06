import { describe, expect, it } from 'vitest';
import type { PaymentRepository } from '../../src/modules/payments/payment.repository.js';
import { ConflictError } from '../../src/shared/errors.js';
import type { Payment } from '../../src/modules/payments/payment.types.js';

export const payment = (overrides: Partial<Payment> = {}): Payment => ({
  id: 'pay-1',
  receiptNumber: 1,
  memberId: 'm-1',
  method: 'cash',
  paymentDate: '2026-10-05',
  lines: [{ kind: 'socialFee', period: '2026-10', amount: 20_000 }],
  total: 20_000,
  createdBy: 'user-secretary',
  createdAt: '2026-10-05T15:00:00.000Z',
  ...overrides,
});

const annulment = { reason: 'Mistake', annulledBy: 'user-head', annulledAt: '2026-10-06T10:00:00.000Z' };

/** Writes payments through the repository's own transaction, as the service does. */
export async function store(repository: PaymentRepository, ...payments: Payment[]): Promise<void> {
  await repository.inTransaction(async (tx) => {
    for (const entry of payments) await tx.insert(entry);
  });
}

/** The behavior every PaymentRepository must have. `repository` returns one over the shared storage. */
export function paymentContract(repository: () => PaymentRepository): void {
  describe('listing', () => {
    it('answers no payments when nothing was written', async () => {
      expect(await repository().list()).toEqual([]);
    });

    it('answers every field as written, club dates as text, in the order the payments were stored', async () => {
      const full = payment({
        id: 'pay-b',
        receiptNumber: 7,
        method: 'qr',
        paymentDate: '2026-02-01',
        lines: [
          { kind: 'activityFee', period: '2026-02', disciplineId: 'basket', amount: 10_000, prorated: true },
          { kind: 'activitySurcharge', period: '2026-02', disciplineId: 'basket', amount: 500 },
        ],
        total: 10_500,
        registration: { enrollmentDate: '2026-02-01' },
        createdAt: '2026-02-01T03:04:05.678Z',
        requestId: 'request-0001',
        annulment,
      });
      const plain = payment({ id: 'pay-a', receiptNumber: 3 });
      await store(repository(), full, plain);
      expect(await repository().list()).toEqual([full, plain]);
    });

    it('leaves out the optional fields a payment does not have', async () => {
      await store(repository(), payment());
      const [stored] = await repository().list();
      expect(Object.keys(stored!).sort()).toEqual(['createdAt', 'createdBy', 'id', 'lines', 'memberId', 'method', 'paymentDate', 'receiptNumber', 'total']);
    });
  });

  describe('inside a transaction', () => {
    it("lists only the member's payments", async () => {
      await store(repository(), payment(), payment({ id: 'pay-2', receiptNumber: 2, memberId: 'm-2' }));
      expect(await repository().inTransaction((tx) => tx.listForMember('m-2'))).toMatchObject([{ id: 'pay-2' }]);
    });

    it('finds a payment by its request id, ignoring an annulled one', async () => {
      await store(repository(), payment({ requestId: 'request-0001', annulment }), payment({ id: 'pay-2', receiptNumber: 2, requestId: 'request-0002' }));
      expect(await repository().inTransaction((tx) => tx.findByRequestId('request-0001'))).toBeUndefined();
      expect(await repository().inTransaction((tx) => tx.findByRequestId('request-0002'))).toMatchObject({ id: 'pay-2' });
    });

    it('takes consecutive receipt numbers from the shared counter', async () => {
      const numbers = await repository().inTransaction(async (tx) => [await tx.nextReceiptNumber(), await tx.nextReceiptNumber()]);
      expect(numbers).toEqual([1, 2]);
      expect(await repository().inTransaction((tx) => tx.nextReceiptNumber())).toBe(3);
    });

    it('rolls back everything, receipt number included, when the work fails', async () => {
      await expect(repository().inTransaction(async (tx) => {
        await tx.insert(payment({ receiptNumber: await tx.nextReceiptNumber() }));
        throw new Error('boom');
      })).rejects.toThrow('boom');
      expect(await repository().list()).toEqual([]);
      expect(await repository().inTransaction((tx) => tx.nextReceiptNumber())).toBe(1);
    });

    it('annuls a payment and keeps its receipt number', async () => {
      await store(repository(), payment());
      const annulled = await repository().inTransaction(async (tx) => {
        expect(await tx.lockForAnnulment('pay-1')).toMatchObject({ id: 'pay-1' });
        return tx.annul('pay-1', annulment);
      });
      expect(annulled).toEqual(payment({ annulment }));
      expect(await repository().list()).toEqual([payment({ annulment })]);
    });

    it('answers undefined when the payment to annul does not exist', async () => {
      expect(await repository().inTransaction((tx) => tx.lockForAnnulment('missing'))).toBeUndefined();
    });
  });

  describe('constraints', () => {
    it('refuses a repeated receipt number', async () => {
      await store(repository(), payment());
      await expect(store(repository(), payment({ id: 'pay-2' }))).rejects.toThrow();
    });

    it('refuses a second payment with the same request id, with a conflict', async () => {
      await store(repository(), payment({ requestId: 'request-0001' }));
      await expect(store(repository(), payment({ id: 'pay-2', receiptNumber: 2, requestId: 'request-0001' }))).rejects.toBeInstanceOf(ConflictError);
    });

    it('lets a request id be used again once its payment was annulled', async () => {
      await store(repository(), payment({ requestId: 'request-0001', annulment }), payment({ id: 'pay-2', receiptNumber: 2, requestId: 'request-0001' }));
      expect(await repository().list()).toHaveLength(2);
    });
  });
}
