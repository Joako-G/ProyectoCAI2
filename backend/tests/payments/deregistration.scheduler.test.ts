import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startDeregistrationScheduler } from '../../src/modules/payments/deregistration.scheduler.js';
import type { DeregistrationRecord } from '../../src/modules/payments/deregistration.types.js';

const DAY = 24 * 60 * 60 * 1000;
const record: DeregistrationRecord = { memberId: 'm1', deregisteredOn: '2026-08-11', frozenThrough: '2026-08', recordedAt: '2026-11-28T10:00:00.000Z', closedOn: null };

function setup(evaluate: () => Promise<{ recorded: DeregistrationRecord[] }> = async () => ({ recorded: [] })) {
  const service = { evaluate: vi.fn(evaluate) };
  const log = vi.fn();
  const scheduler = startDeregistrationScheduler({ service, log });
  return { service, log, scheduler };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('deregistration scheduler', () => {
  it('evaluates at startup and then once a day', async () => {
    const { service, scheduler } = setup();
    await vi.advanceTimersByTimeAsync(0);
    expect(service.evaluate).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(DAY);
    expect(service.evaluate).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(DAY);
    expect(service.evaluate).toHaveBeenCalledTimes(3);
    scheduler.stop();
  });

  it('reports how many deregistrations a check recorded', async () => {
    const { scheduler, log } = setup(async () => ({ recorded: [record] }));
    await vi.advanceTimersByTimeAsync(0);
    expect(await scheduler.tick()).toEqual({ outcome: 'ran', recorded: 1 });
    expect(log).not.toHaveBeenCalled();
    scheduler.stop();
  });

  it('deactivates the unpaid members after storing the standings, and reports a failure without stopping', async () => {
    const steps: string[] = [];
    const log = vi.fn();
    const service = {
      evaluate: async () => (steps.push('deregistrations'), { recorded: [] }),
      deactivateUnpaid: async () => {
        steps.push('deactivations');
        throw new Error('down');
      },
    };
    const scheduler = startDeregistrationScheduler({ service, standings: { evaluate: async () => (steps.push('standings'), { changed: 0 }) }, log });
    await vi.advanceTimersByTimeAsync(0);
    expect(steps).toEqual(['deregistrations', 'standings', 'deactivations']);
    expect(log).toHaveBeenCalledWith('The scheduled deactivation of unpaid members failed');
    expect((await scheduler.tick()).outcome).toBe('failed');
    scheduler.stop();
  });

  it('never overlaps two evaluations', async () => {
    let finish!: () => void;
    let first = true;
    const { service, scheduler } = setup(() => {
      if (!first) return Promise.resolve({ recorded: [] });
      first = false;
      return new Promise((resolve) => { finish = () => resolve({ recorded: [] }); });
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(await scheduler.tick()).toEqual({ outcome: 'busy', recorded: 0 });
    expect(service.evaluate).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect((await scheduler.tick()).outcome).toBe('ran');
    scheduler.stop();
  });

  it('logs and survives a failing evaluation, without leaking the error text', async () => {
    const { scheduler, log } = setup(async () => { throw new Error('secret path'); });
    await vi.advanceTimersByTimeAsync(0);
    expect(await scheduler.tick()).toEqual({ outcome: 'failed', recorded: 0 });
    expect(log).toHaveBeenCalledWith('The scheduled deregistration check failed');
    scheduler.stop();
  });

  it('stops after stop() and does not keep the process alive', async () => {
    const { service, scheduler } = setup();
    await vi.advanceTimersByTimeAsync(0);
    scheduler.stop();
    await vi.advanceTimersByTimeAsync(3 * DAY);
    expect(service.evaluate).toHaveBeenCalledTimes(1);

    const unref = vi.fn();
    const spy = vi.spyOn(globalThis, 'setInterval').mockReturnValue({ unref } as unknown as ReturnType<typeof setInterval>);
    setup().scheduler.stop();
    expect(unref).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('deregistration scheduler with the standing step', () => {
  function setupBoth({ deregistration = async () => ({ recorded: [] as DeregistrationRecord[] }), standing = async () => ({ evaluatedAt: '2026-11-28T10:00:00.000Z', changed: 0 }) } = {}) {
    const order: string[] = [];
    const service = { evaluate: vi.fn(async () => { order.push('deregistrations'); return deregistration(); }) };
    const standings = { evaluate: vi.fn(async () => { order.push('standings'); return standing(); }) };
    const log = vi.fn();
    const scheduler = startDeregistrationScheduler({ service, standings, log });
    return { service, standings, log, scheduler, order };
  }

  it('runs the deregistrations first and then the standings, at start and every day', async () => {
    const { standings, scheduler, order } = setupBoth();
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual(['deregistrations', 'standings']);
    await vi.advanceTimersByTimeAsync(DAY);
    expect(standings.evaluate).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });

  it('reports both steps', async () => {
    const { scheduler, log } = setupBoth({ deregistration: async () => ({ recorded: [record] }), standing: async () => ({ evaluatedAt: 'x', changed: 4 }) });
    await vi.advanceTimersByTimeAsync(0);
    expect(await scheduler.tick()).toEqual({ outcome: 'ran', recorded: 1, standings: { outcome: 'ran', changed: 4 } });
    expect(log).not.toHaveBeenCalled();
    scheduler.stop();
  });

  it('still updates the standings when the deregistration check fails, with a fixed message', async () => {
    const { standings, scheduler, log } = setupBoth({ deregistration: async () => { throw new Error('secret path'); } });
    await vi.advanceTimersByTimeAsync(0);
    expect(await scheduler.tick()).toEqual({ outcome: 'failed', recorded: 0, standings: { outcome: 'ran', changed: 0 } });
    expect(standings.evaluate).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith('The scheduled deregistration check failed');
    expect(log).not.toHaveBeenCalledWith(expect.stringContaining('secret'));
    scheduler.stop();
  });

  it('still records the deregistrations when the standing update fails, with a fixed message', async () => {
    const { service, scheduler, log } = setupBoth({ standing: async () => { throw new Error('secret path'); } });
    await vi.advanceTimersByTimeAsync(0);
    expect(await scheduler.tick()).toEqual({ outcome: 'ran', recorded: 0, standings: { outcome: 'failed', changed: 0 } });
    expect(service.evaluate).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith('The scheduled standing update failed');
    expect(log).not.toHaveBeenCalledWith(expect.stringContaining('secret'));
    scheduler.stop();
  });
});
