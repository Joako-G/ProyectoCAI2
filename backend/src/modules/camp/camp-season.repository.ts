import type { CampSeason } from './camp-season.types.js';

export interface CampSeasonRepository {
  // Nothing stored reads as the default season.
  read(): Promise<CampSeason>;
  /** Stores the season and answers the one it replaced, as one unit. */
  replace(season: CampSeason): Promise<CampSeason>;
}
