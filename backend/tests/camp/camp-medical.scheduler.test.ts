import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startCampMedicalPurgeScheduler } from '../../src/modules/camp/camp-medical.scheduler.js';
import { createCampMedicalService } from '../../src/modules/camp/camp-medical.service.js';
import { DEFAULT_CAMP_SEASON } from '../../src/modules/camp/camp-season.types.js';

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/** The real service with an injected clock over a repository that only counts the purges. */
function setup(start: string, purge: () => Promise<number> = async () => 0) {
  const clock = { now: new Date(start) };
  const repository = { find: async () => undefined, save: async () => undefined, purge: vi.fn(purge) };
  const service = createCampMedicalService({
    repository,
    enrollments: { find: async () => undefined },
    seasons: { get: async () => ({ ...DEFAULT_CAMP_SEASON }) },
    audit: { record: async () => undefined },
    now: () => clock.now,
  });
  const log = vi.fn();
  return { clock, repository, service, log, scheduler: startCampMedicalPurgeScheduler({ service, log }) };
}

describe('camp medical record purge scheduler', () => {
  it('checks at start and then once a day, and purges only after the season ends', async () => {
    const { clock, repository, scheduler } = setup('2027-02-28T15:00:00Z');
    await vi.advanceTimersByTimeAsync(0);
    expect(repository.purge).not.toHaveBeenCalled();

    clock.now = new Date('2027-03-01T15:00:00Z');
    await vi.advanceTimersByTimeAsync(DAY);
    expect(repository.purge).toHaveBeenCalledWith('2026-12-14', '2027-02-28', '2027-03-01T15:00:00.000Z');
    scheduler.stop();
  });

  it('purges at start when the season ended while the server was off', async () => {
    const { repository, scheduler } = setup('2027-04-10T15:00:00Z', async () => 3);
    await vi.advanceTimersByTimeAsync(0);
    expect(repository.purge).toHaveBeenCalledTimes(1);
    expect(await scheduler.tick()).toEqual({ outcome: 'ran', count: 3 });
    scheduler.stop();
  });

  it('logs a failed check with a fixed message and tries again the next day', async () => {
    const { repository, log, scheduler } = setup('2027-03-05T15:00:00Z', async () => { throw new Error('Penicilina'); });
    await vi.advanceTimersByTimeAsync(0);
    expect(await scheduler.tick()).toEqual({ outcome: 'failed', count: 0 });
    expect(log).toHaveBeenCalledWith('The scheduled camp medical record purge failed');
    const calls = repository.purge.mock.calls.length;
    await vi.advanceTimersByTimeAsync(DAY);
    expect(repository.purge).toHaveBeenCalledTimes(calls + 1);
    scheduler.stop();
  });

  it('never overlaps two checks and stops after stop()', async () => {
    let finish!: () => void;
    const { repository, scheduler } = setup('2027-03-05T15:00:00Z', () => new Promise((resolve) => { finish = () => resolve(0); }));
    await vi.advanceTimersByTimeAsync(0);
    expect(await scheduler.tick()).toEqual({ outcome: 'busy', count: 0 });
    finish();
    scheduler.stop();
    await vi.advanceTimersByTimeAsync(3 * DAY);
    expect(repository.purge).toHaveBeenCalledTimes(1);
  });
});
