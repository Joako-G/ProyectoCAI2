import { describe, expect, it } from 'vitest';
import type { CashCountRepository } from '../../src/modules/cashcount/cashcount.repository.js';
import type { CashCount } from '../../src/modules/cashcount/cashcount.types.js';
import { ConflictError } from '../../src/shared/errors.js';

export const cashCount = (overrides: Partial<CashCount> = {}): CashCount => ({
  id: 'c1',
  businessDate: '2026-10-05',
  expected: {
    total: 1500,
    cash: 1000,
    byMethod: [
      { method: 'cash', total: 1000 },
      { method: 'qr', total: 500 },
    ],
    byConcept: [{ concept: 'socialFee', total: 1500 }],
  },
  countedCash: 1000,
  variance: 0,
  closedBy: 'user-head',
  closedAt: '2026-10-05T21:00:00.000Z',
  ...overrides,
});

/** The behavior every CashCountRepository must have. `repository` returns one over the shared storage. */
export function cashCountContract(repository: () => CashCountRepository): void {
  describe('listing', () => {
    it('answers no closes when nothing was stored', async () => {
      expect(await repository().list()).toEqual([]);
    });

    it('lists the closes in the order they were stored', async () => {
      const first = cashCount({ id: 'c2', businessDate: '2026-10-06' });
      const second = cashCount({ id: 'c1', businessDate: '2026-10-05' });
      await repository().insertIfDayOpen(first);
      await repository().insertIfDayOpen(second);
      expect(await repository().list()).toEqual([first, second]);
    });
  });

  describe('closing a day', () => {
    it('stores the close as it is and answers it', async () => {
      const close = cashCount({ countedCash: 900, variance: -100, varianceNote: 'Vuelto de más' });
      expect(await repository().insertIfDayOpen(close)).toEqual(close);
      expect(await repository().list()).toEqual([close]);
    });

    it('keeps a close without a note free of the field, not undefined', async () => {
      await repository().insertIfDayOpen(cashCount());
      expect('varianceNote' in (await repository().list())[0]!).toBe(false);
    });

    it('keeps the concepts of trial classes and rentals in the snapshot', async () => {
      const close = cashCount({ expected: { total: 7000, cash: 7000, byMethod: [{ method: 'cash', total: 7000 }], byConcept: [{ concept: 'trialClass', total: 3000 }, { concept: 'rental', total: 4000 }] } });
      await repository().insertIfDayOpen(close);
      expect(await repository().list()).toEqual([close]);
    });

    it('keeps a negative variance and amounts beyond 32 bits', async () => {
      const close = cashCount({ countedCash: 0, variance: -9_000_000_000, expected: { total: 9_000_000_000, cash: 9_000_000_000, byMethod: [{ method: 'cash', total: 9_000_000_000 }], byConcept: [{ concept: 'socialFee', total: 9_000_000_000 }] } });
      await repository().insertIfDayOpen(close);
      expect(await repository().list()).toEqual([close]);
    });

    it('refuses a second close of the same day, keeping the first', async () => {
      const first = cashCount();
      await repository().insertIfDayOpen(first);
      const attempt = repository().insertIfDayOpen(cashCount({ id: 'c2', countedCash: 5, variance: -995 }));
      await expect(attempt).rejects.toBeInstanceOf(ConflictError);
      await expect(attempt).rejects.toThrow('The day 2026-10-05 is already closed');
      expect(await repository().list()).toEqual([first]);
    });

    it('closes different days independently', async () => {
      await repository().insertIfDayOpen(cashCount());
      await repository().insertIfDayOpen(cashCount({ id: 'c2', businessDate: '2026-10-06' }));
      expect(await repository().list()).toHaveLength(2);
    });
  });
}
