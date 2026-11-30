import type { DeregistrationRecord } from './deregistration.types.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DeregistrationSchedulerDeps {
  service: { evaluate(): Promise<{ recorded: DeregistrationRecord[] }> };
  /** How often to evaluate. */
  intervalMs?: number;
  log?: (message: string) => void;
}

export type DeregistrationTick = { outcome: 'ran' | 'failed' | 'busy'; recorded: number };

/**
 * Evaluates at start and then once a day while the backend runs, recording every member who has reached deregistration.
 * The date stored is rebuilt from the payments, so a machine that was off still stores the real day at the next check.
 */
export function startDeregistrationScheduler({ service, intervalMs = DAY_MS, log = console.error }: DeregistrationSchedulerDeps) {
  let ticking = false;

  async function tick(): Promise<DeregistrationTick> {
    if (ticking) return { outcome: 'busy', recorded: 0 };
    ticking = true;
    try {
      return { outcome: 'ran', recorded: (await service.evaluate()).recorded.length };
    } catch {
      // Never stops the backend or the next check, and never prints the error: it can carry a file path.
      log('The scheduled deregistration check failed');
      return { outcome: 'failed', recorded: 0 };
    } finally {
      ticking = false;
    }
  }

  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  // The timer alone must never keep the process, or a test run, alive.
  timer.unref();

  return { tick, stop: () => clearInterval(timer) };
}
