import type { StandingsData } from './standing.types.js';

export interface StandingRepository {
  /** The stored standings; a missing file reads as empty. Rejects a malformed file. */
  read(): Promise<StandingsData>;
  /**
   * Replaces the standings with what `compute` returns for the current ones, as one read-check-write unit.
   * A malformed file rejects before `compute` runs and is never overwritten.
   */
  apply(compute: (current: StandingsData) => StandingsData): Promise<StandingsData>;
}
