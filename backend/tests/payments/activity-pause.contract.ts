import { describe, expect, it } from 'vitest';
import type { ActivityPause } from '../../src/modules/payments/activity-pause.types.js';
import type { ActivityPauseRepository } from '../../src/modules/payments/activity-pause.repository.js';

export const pause = (overrides: Partial<ActivityPause> = {}): ActivityPause => ({
  id: 'pause-1',
  memberId: 'm1',
  disciplineId: 'basket',
  period: '2026-10',
  markedBy: 'user-secretary',
  markedAt: '2026-10-05T15:00:00.000Z',
  ...overrides,
});

/** The behavior every ActivityPauseRepository must have. `repository` returns one over the shared storage. */
export function activityPauseContract(repository: () => ActivityPauseRepository): void {
  it('answers no marks when nothing was written', async () => {
    expect(await repository().list()).toEqual([]);
  });

  it('adds a mark and refuses a second one for the same member, discipline and month', async () => {
    const repo = repository();
    expect(await repo.addIfAbsent(pause())).toBe(true);
    expect(await repo.addIfAbsent(pause({ id: 'pause-2' }))).toBe(false);
    expect(await repo.list()).toEqual([pause()]);
  });

  it('keeps marks that differ in member, discipline or month, in the order they were added', async () => {
    const repo = repository();
    await repo.addIfAbsent(pause());
    expect(await repo.addIfAbsent(pause({ id: 'b', memberId: 'm2' }))).toBe(true);
    expect(await repo.addIfAbsent(pause({ id: 'c', disciplineId: 'volley' }))).toBe(true);
    expect(await repo.addIfAbsent(pause({ id: 'd', period: '2026-11' }))).toBe(true);
    expect((await repo.list()).map((entry) => entry.id)).toEqual(['pause-1', 'b', 'c', 'd']);
  });

  it('answers the instant it was marked at, as written', async () => {
    await repository().addIfAbsent(pause({ markedAt: '2026-10-05T03:04:05.678Z' }));
    expect((await repository().list())[0]?.markedAt).toBe('2026-10-05T03:04:05.678Z');
  });

  it('adds exactly one mark when the same mark is added concurrently', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, (_, index) => repository().addIfAbsent(pause({ id: `pause-${index}` }))));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await repository().list()).toHaveLength(1);
  });

  describe('removing', () => {
    it('removes exactly the named mark and says whether there was one', async () => {
      const repo = repository();
      await repo.addIfAbsent(pause());
      await repo.addIfAbsent(pause({ id: 'b', period: '2026-11' }));
      expect(await repo.remove('m1', 'basket', '2026-10')).toBe(true);
      expect(await repo.remove('m1', 'basket', '2026-10')).toBe(false);
      expect((await repo.list()).map((entry) => entry.id)).toEqual(['b']);
    });

    it('allows marking the same month again after it was removed', async () => {
      const repo = repository();
      await repo.addIfAbsent(pause());
      await repo.remove('m1', 'basket', '2026-10');
      expect(await repo.addIfAbsent(pause({ id: 'again' }))).toBe(true);
    });
  });
}
