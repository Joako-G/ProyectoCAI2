import { afterEach, describe, expect, it } from 'vitest';
import { basket, person, setupStandings } from '../standings/standing.helpers.js';

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

async function setup() {
  const context = await setupStandings([person('m1', '1'), person('m2', '2')], [basket('m1', '2026-10-01'), basket('m2', '2026-10-01')], [], '2026-11-05T15:00:00Z');
  cleanups.push(context.cleanup);
  return context;
}

describe('concurrent standing runs (one lock for the whole snapshot)', () => {
  it('adds each first-evaluation history entry once when the daily run and "Actualizar ahora" overlap', async () => {
    const { service, repository } = await setup();
    await Promise.all([service.evaluate(), service.evaluate(), service.evaluate(), service.evaluate()]);
    const { history, members } = await repository.read();
    expect(history.map((entry) => entry.memberId).sort()).toEqual(['m1', 'm2']);
    expect(Object.keys(members).sort()).toEqual(['m1', 'm2']);
  });

  it('reports the changes of the run that wrote them and none for the run that found nothing new', async () => {
    const { service } = await setup();
    const results = await Promise.all([service.evaluate(), service.evaluate()]);
    expect(results.map((result) => result.changed).sort()).toEqual([0, 2]);
  });

  it('keeps a history that matches the standings after overlapping runs with a change in between', async () => {
    const { service, repository, state } = await setup();
    await service.evaluate();
    state.now = new Date('2026-12-20T15:00:00Z');
    await Promise.all([service.evaluate(), service.evaluate()]);
    const { history, members } = await repository.read();
    for (const [memberId, entry] of Object.entries(members)) {
      const own = history.filter((change) => change.memberId === memberId);
      expect(own.at(-1)?.to).toBe(entry.standing);
      // No two consecutive entries repeat a standing: a duplicated change would show as a repeat.
      expect(own.map((change) => change.to).filter((to, index, all) => index === 0 || to !== all[index - 1])).toEqual(own.map((change) => change.to));
    }
  });
});
