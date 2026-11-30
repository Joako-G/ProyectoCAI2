import type { ActivityPause } from './activity-pause.types.js';
import type { Period } from './pricing.types.js';

/** What the services that read an account need: the marks, whatever their month. */
export interface ActivityPauseSource {
  list(): Promise<ActivityPause[]>;
}

export interface ActivityPauseRepository extends ActivityPauseSource {
  /**
   * Adds the mark unless the member already has one for that discipline and month, as one read-check-write unit.
   * Returns whether it was added. A missing file reads as no marks.
   */
  addIfAbsent(pause: ActivityPause): Promise<boolean>;
  /** Removes that member's mark for the discipline and month, as one read-check-write unit; false when there was none. */
  remove(memberId: string, disciplineId: string, period: Period): Promise<boolean>;
}
