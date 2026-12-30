import { describe, expect, it } from 'vitest';
import type { DeregistrationRepository } from '../../src/modules/payments/deregistration.repository.js';
import type { DeregistrationRecord } from '../../src/modules/payments/deregistration.types.js';

export const record = (overrides: Partial<DeregistrationRecord> = {}): DeregistrationRecord => ({
  memberId: 'm-1',
  deregisteredOn: '2026-10-11',
  frozenThrough: '2026-10',
  recordedAt: '2026-11-28T15:00:00.000Z',
  closedOn: null,
  ...overrides,
});

/** The behavior every DeregistrationRepository must have. `repository` returns one over the shared storage. */
export function deregistrationContract(repository: () => DeregistrationRepository): void {
  describe('listing', () => {
    it('answers no records when nothing was written', async () => {
      expect(await repository().list()).toEqual([]);
    });

    it('answers every field as it was written, dates as club dates, in the order the records were opened', async () => {
      const first = record({ memberId: 'b' });
      const second = record({ memberId: 'a', deregisteredOn: '2026-08-11', frozenThrough: '2026-08', recordedAt: '2026-09-01T03:04:05.678Z', closedOn: '2026-09-02' });
      await repository().openIfAbsent(first);
      await repository().openIfAbsent(second);
      expect(await repository().list()).toEqual([first, second]);
    });
  });

  describe('opening', () => {
    it('opens a record only when the member has no open one', async () => {
      const repo = repository();
      expect(await repo.openIfAbsent(record())).toBe(true);
      expect(await repo.openIfAbsent(record({ deregisteredOn: '2026-09-11' }))).toBe(false);
      expect(await repo.list()).toEqual([record()]);
    });

    it('opens one record per member independently', async () => {
      const repo = repository();
      expect(await repo.openIfAbsent(record({ memberId: 'm-1' }))).toBe(true);
      expect(await repo.openIfAbsent(record({ memberId: 'm-2' }))).toBe(true);
      expect(await repo.list()).toHaveLength(2);
    });

    it('opens a new record for a member whose earlier record was closed', async () => {
      const repo = repository();
      await repo.openIfAbsent(record({ deregisteredOn: '2026-02-11', frozenThrough: '2026-02' }));
      await repo.close('m-1', '2026-04-02');
      expect(await repo.openIfAbsent(record())).toBe(true);
      expect((await repo.list()).map((entry) => entry.closedOn)).toEqual(['2026-04-02', null]);
    });

    it('opens exactly one record when the same member is opened concurrently', async () => {
      const results = await Promise.all(Array.from({ length: 8 }, (_, index) => repository().openIfAbsent(record({ deregisteredOn: `2026-10-${String(11 + index).padStart(2, '0')}` }))));
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await repository().list()).toHaveLength(1);
    });
  });

  describe('waiving the debt of a deactivation', () => {
    const waiver = { on: '2026-11-20', reason: 'Se mudó', waivedBy: 'u-1', lines: [{ kind: 'socialFee' as const, period: '2026-10', amount: 20000 }], total: 20000 };

    it('opens the given record when there is none, and undoing it removes the record', async () => {
      const repo = repository();
      expect(await repo.waive(record(), waiver)).toBe(true);
      expect(await repo.list()).toEqual([record({ waiver: { ...waiver, openedRecord: true } })]);
      await repo.undoWaiver('m-1');
      expect(await repo.list()).toEqual([]);
    });

    it('is stored on the open record when there is one, and undoing it leaves that record', async () => {
      const repo = repository();
      await repo.openIfAbsent(record());
      expect(await repo.waive(record({ deregisteredOn: '2026-11-20', frozenThrough: '2026-11' }), waiver)).toBe(true);
      expect(await repo.list()).toEqual([record({ waiver: { ...waiver, openedRecord: false } })]);
      await repo.undoWaiver('m-1');
      expect(await repo.list()).toEqual([record({ keptActive: true })]);
    });

    it('never replaces a waiver, and survives closing, after which it cannot be undone', async () => {
      const repo = repository();
      await repo.waive(record(), waiver);
      expect(await repo.waive(record(), { ...waiver, total: 1 })).toBe(false);
      await repo.close('m-1', '2027-01-05');
      await repo.undoWaiver('m-1');
      expect(await repo.list()).toEqual([record({ closedOn: '2027-01-05', waiver: { ...waiver, openedRecord: true } })]);
    });
  });

  describe('closing', () => {
    it('sets closedOn on the open record and reports it', async () => {
      const repo = repository();
      await repo.openIfAbsent(record());
      expect(await repo.close('m-1', '2026-11-28')).toBe(true);
      expect(await repo.list()).toEqual([record({ closedOn: '2026-11-28' })]);
    });

    it('does nothing and reports false when the member has no open record, repeating it included', async () => {
      const repo = repository();
      expect(await repo.close('m-1', '2026-11-28')).toBe(false);
      await repo.openIfAbsent(record());
      await repo.close('m-1', '2026-11-28');
      expect(await repo.close('m-1', '2026-12-01')).toBe(false);
      expect((await repo.list())[0]?.closedOn).toBe('2026-11-28');
    });

    it('refuses a close date that is not a date, without touching the record', async () => {
      const repo = repository();
      await repo.openIfAbsent(record());
      await expect(repo.close('m-1', 'tomorrow')).rejects.toThrow();
      expect((await repo.list())[0]?.closedOn).toBeNull();
    });

    it('closes only the open record of the member and leaves other members alone', async () => {
      const repo = repository();
      await repo.openIfAbsent(record());
      await repo.openIfAbsent(record({ memberId: 'm-2' }));
      await repo.close('m-1', '2026-11-28');
      expect((await repo.list()).map((entry) => entry.closedOn)).toEqual(['2026-11-28', null]);
    });
  });
}
