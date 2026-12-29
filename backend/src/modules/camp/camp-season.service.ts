import { changedFields } from '../audit/audit.fields.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import type { CampSeasonRepository } from './camp-season.repository.js';
import type { CampSeason } from './camp-season.types.js';

export interface CampSeasonServiceDeps {
  repository: CampSeasonRepository;
  audit: AuditRecorder;
}

export function createCampSeasonService({ repository, audit }: CampSeasonServiceDeps) {
  return {
    get: (): Promise<CampSeason> => repository.read(),

    /** Takes a season already checked by `parseCampSeason`. */
    async replace(season: CampSeason, actorId: string): Promise<CampSeason> {
      const before = await repository.replace(season);
      await audit.record({
        actorId,
        action: 'update',
        entityType: 'camp_season',
        entityId: 'camp_season',
        changedFields: changedFields({ ...before }, { ...season }),
      });
      return season;
    },
  };
}

export type CampSeasonService = ReturnType<typeof createCampSeasonService>;
