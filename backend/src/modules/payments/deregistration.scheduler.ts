import { runChecks, type ChecksDeps } from '../standings/standing.checks.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DeregistrationSchedulerDeps {
  service: ChecksDeps['deregistrations'];
  /** The standing step (RF-26), run right after the deregistrations. Optional: without it the scheduler only records deregistrations. */
  standings?: ChecksDeps['standings'];
  /** How often to evaluate. */
  intervalMs?: number;
  log?: (message: string) => void;
}

export type DeregistrationTick = {
  outcome: 'ran' | 'failed' | 'busy';
  recorded: number;
  /** Present only when a standing step is configured and the tick was not busy. */
  standings?: { outcome: 'ran' | 'failed'; changed: number };
};

/**
 * Evaluates at start and then once a day while the backend runs: first recording every member who has reached
 * deregistration, then storing every active member's standing. The two steps are isolated, so a failure in one never stops the other.
 * The date stored is rebuilt from the payments, so a machine that was off still stores the real day at the next check.
 */
export function startDeregistrationScheduler({ service, standings, intervalMs = DAY_MS, log = console.error }: DeregistrationSchedulerDeps) {
  let ticking = false;

  async function tick(): Promise<DeregistrationTick> {
    if (ticking) return { outcome: 'busy', recorded: 0 };
    ticking = true;
    try {
      // Never throws and never stops the backend or the next check; the failures are logged with fixed messages.
      const result = await runChecks({ deregistrations: service, ...(standings ? { standings } : {}), log });
      return { outcome: result.outcome, recorded: result.recorded, ...(result.standings ? { standings: { outcome: result.standings.outcome, changed: result.standings.changed } } : {}) };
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
