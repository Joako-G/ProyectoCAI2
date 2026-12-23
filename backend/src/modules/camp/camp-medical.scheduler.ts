import type { CampMedicalService } from './camp-medical.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CampMedicalPurgeSchedulerDeps {
  service: Pick<CampMedicalService, 'purgeAfterSeason'>;
  /** How often to check. */
  intervalMs?: number;
  log?: (message: string) => void;
}

export type CampMedicalPurgeTick = { outcome: 'ran' | 'failed' | 'busy'; count: number };

/**
 * Checks at start and then once a day while the backend runs whether the camp season has ended, and deletes its medical
 * records. A machine that was off purges at its next start.
 */
export function startCampMedicalPurgeScheduler({ service, intervalMs = DAY_MS, log = console.error }: CampMedicalPurgeSchedulerDeps) {
  let ticking = false;

  async function tick(): Promise<CampMedicalPurgeTick> {
    if (ticking) return { outcome: 'busy', count: 0 };
    ticking = true;
    try {
      return { outcome: 'ran', count: await service.purgeAfterSeason() };
    } catch {
      // A fixed message: an error text could repeat a row with health data.
      log('The scheduled camp medical record purge failed');
      return { outcome: 'failed', count: 0 };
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
