import { describe, expect, it } from 'vitest';
import type { StandingRepository } from '../../src/modules/standings/standing.repository.js';
import type { StandingChange, StandingsData, StoredStanding } from '../../src/modules/standings/standing.types.js';

export const stored = (overrides: Partial<StoredStanding> = {}): StoredStanding => ({
  standing: 'debtor',
  since: '2026-09-11',
  dueMonths: 2,
  lastPaymentOn: '2026-08-04',
  ...overrides,
});

export const change = (overrides: Partial<StandingChange> = {}): StandingChange => ({
  memberId: 'm1',
  from: null,
  to: 'debtor',
  on: '2026-11-05',
  recordedAt: '2026-11-05T15:00:00.000Z',
  ...overrides,
});

export const snapshot = (overrides: Partial<StandingsData> = {}): StandingsData => ({
  evaluatedAt: '2026-11-05T15:00:00.000Z',
  members: { m1: stored() },
  history: [change()],
  ...overrides,
});

/** The behavior every StandingRepository must have. `repository` returns one over the shared storage. */
export function standingContract(repository: () => StandingRepository): void {
  describe('reading', () => {
    it('reads nothing stored as empty', async () => {
      expect(await repository().read()).toEqual({ evaluatedAt: null, members: {}, history: [] });
    });

    it('reads back exactly what an apply stored, with a null last payment and a null first "from"', async () => {
      const data = snapshot({ members: { m1: stored(), m2: stored({ standing: 'up_to_date', since: '2026-11-02', dueMonths: 0, lastPaymentOn: null }) } });
      await repository().apply(() => data);
      expect(await repository().read()).toEqual(data);
    });
  });

  describe('applying', () => {
    it('hands the stored standings to compute', async () => {
      await repository().apply(() => snapshot());
      let seen: StandingsData | undefined;
      await repository().apply((current) => {
        seen = current;
        return current;
      });
      expect(seen).toEqual(snapshot());
    });

    it('answers what it stored', async () => {
      expect(await repository().apply(() => snapshot())).toEqual(snapshot());
    });

    it('replaces the members: one who is no longer tracked is dropped, a changed one is updated', async () => {
      await repository().apply(() => snapshot({ members: { m1: stored(), m2: stored() } }));
      const next = { m1: stored({ standing: 'deregistered', since: '2026-10-01', dueMonths: 3 }) };
      await repository().apply((current) => ({ ...current, members: next }));
      expect((await repository().read()).members).toEqual(next);
    });

    it('appends history in order across applies and keeps every earlier entry', async () => {
      const first = change();
      const second = change({ memberId: 'm2', recordedAt: '2026-11-05T15:00:00.000Z' });
      const third = change({ from: 'debtor', to: 'up_to_date', on: '2026-11-20', recordedAt: '2026-11-20T15:00:00.000Z' });
      await repository().apply((current) => ({ ...current, history: [first, second] }));
      await repository().apply((current) => ({ ...current, history: [...current.history, third] }));
      expect((await repository().read()).history).toEqual([first, second, third]);
    });

    it('moves the evaluation instant', async () => {
      await repository().apply(() => snapshot());
      await repository().apply((current) => ({ ...current, evaluatedAt: '2026-11-06T15:00:00.000Z' }));
      expect((await repository().read()).evaluatedAt).toBe('2026-11-06T15:00:00.000Z');
    });

    it('stores nothing when compute throws', async () => {
      await repository().apply(() => snapshot());
      await expect(
        repository().apply(() => {
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      expect(await repository().read()).toEqual(snapshot());
    });

    it('refuses a result that drops earlier history, storing nothing', async () => {
      await repository().apply(() => snapshot());
      await expect(repository().apply((current) => ({ ...current, history: [] }))).rejects.toThrow(/history/);
      expect(await repository().read()).toEqual(snapshot());
    });
  });
}
