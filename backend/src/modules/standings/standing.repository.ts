import type { StandingsData } from './standing.types.js';

export interface StandingRepository {
  /** The stored standings; nothing stored reads as empty. Rejects stored data with the wrong shape. */
  read(): Promise<StandingsData>;
  /**
   * Replaces the standings with what `compute` returns for the current ones, as one read-check-write unit: two runs
   * (the daily one and "Actualizar ahora") never interleave. The history is append-only: `compute` returns the current
   * history plus the new entries, and a result that drops earlier history is refused. Nothing is stored when `compute` throws.
   */
  apply(compute: (current: StandingsData) => StandingsData): Promise<StandingsData>;
}
