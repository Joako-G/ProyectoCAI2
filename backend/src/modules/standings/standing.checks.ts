import type { DeregistrationRecord } from '../payments/deregistration.types.js';

export interface ChecksDeps {
  /** The deregistration pass; runs first, so the standing step sees the records it opens. */
  deregistrations: {
    evaluate(): Promise<{ recorded: DeregistrationRecord[] }>;
    /** The deactivation pass; runs last, so the history keeps the change of standing that led to it. Optional. */
    deactivateUnpaid?(): Promise<{ deactivated: string[] }>;
  };
  /** The standing pass; optional so the deregistration check can run alone. */
  standings?: { evaluate(): Promise<{ evaluatedAt?: string; changed: number }> };
  log: (message: string) => void;
}

export interface ChecksResult {
  outcome: 'ran' | 'failed';
  recorded: number;
  /** Absent when no standing step is configured. */
  standings?: { outcome: 'ran' | 'failed'; changed: number; evaluatedAt?: string };
}

/**
 * The daily steps in order, each isolated: a failure in one is logged with a fixed message (the error can carry a file
 * path, so it is never printed) and never stops the other. The scheduler and "Actualizar ahora" both run exactly this.
 */
export async function runChecks(deps: ChecksDeps): Promise<ChecksResult> {
  const result = await recordStandings(deps);
  try {
    await deps.deregistrations.deactivateUnpaid?.();
  } catch {
    result.outcome = 'failed';
    deps.log('The scheduled deactivation of unpaid members failed');
  }
  return result;
}

async function recordStandings({ deregistrations, standings, log }: ChecksDeps): Promise<ChecksResult> {
  let outcome: ChecksResult['outcome'] = 'ran';
  let recorded = 0;
  try {
    recorded = (await deregistrations.evaluate()).recorded.length;
  } catch {
    outcome = 'failed';
    log('The scheduled deregistration check failed');
  }
  if (!standings) return { outcome, recorded };
  try {
    const result = await standings.evaluate();
    return { outcome, recorded, standings: { outcome: 'ran', changed: result.changed, ...(result.evaluatedAt ? { evaluatedAt: result.evaluatedAt } : {}) } };
  } catch {
    log('The scheduled standing update failed');
    return { outcome, recorded, standings: { outcome: 'failed', changed: 0 } };
  }
}

/** What "Actualizar ahora" calls: the same two steps, answering the standing run, and refusing when that step failed. */
export function createStandingRefresh(deps: ChecksDeps & Required<Pick<ChecksDeps, 'standings'>>) {
  return async (): Promise<{ evaluatedAt: string; changed: number }> => {
    const result = await runChecks(deps);
    if (result.standings?.outcome !== 'ran' || !result.standings.evaluatedAt) throw new Error('The standing update failed');
    return { evaluatedAt: result.standings.evaluatedAt, changed: result.standings.changed };
  };
}
