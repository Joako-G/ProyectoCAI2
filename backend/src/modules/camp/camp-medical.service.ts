import { toIsoDate } from '../../shared/date.js';
import { NotFoundError } from '../../shared/errors.js';
import { changedFields } from '../audit/audit.fields.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import { SYSTEM_ACTOR_ID } from '../audit/audit.types.js';
import type { CampMedicalRepository } from './camp-medical.repository.js';
import type { CampMedicalRecord } from './camp-medical.types.js';
import { parseMedicalRecord } from './camp-medical.validation.js';
import type { CampSeason } from './camp-season.types.js';

export interface CampMedicalServiceDeps {
  repository: CampMedicalRepository;
  enrollments: { find(id: string): Promise<unknown> };
  seasons: { get(): Promise<CampSeason> };
  audit: AuditRecorder;
  now?: () => Date;
}

export function createCampMedicalService({ repository, enrollments, seasons, audit, now = () => new Date() }: CampMedicalServiceDeps) {
  /**
   * Deletes the medical records of the enrollments that start within the current season; enrollments and charges stay.
   * Safe to repeat: with nothing to delete it changes and audits nothing.
   */
  async function purge(actorId: string): Promise<number> {
    const { startDate, endDate } = await seasons.get();
    const count = await repository.purge(startDate, endDate, now().toISOString());
    // The id carries the season and the count, never whose records they were.
    if (count > 0) await audit.record({ actorId, action: 'delete', entityType: 'camp_medical_purge', entityId: `${startDate}_${count}` });
    return count;
  }

  return {
    purge,

    /** The automatic purge: only once the club's today is after the last day of the season. */
    async purgeAfterSeason(): Promise<number> {
      const { endDate } = await seasons.get();
      return toIsoDate(now()) > endDate ? purge(SYSTEM_ACTOR_ID) : 0;
    },

    async get(enrollmentId: string): Promise<CampMedicalRecord> {
      if (!(await enrollments.find(enrollmentId))) throw new NotFoundError('Camp enrollment not found');
      const record = await repository.find(enrollmentId);
      if (!record) throw new NotFoundError('Medical record not found');
      return record;
    },

    async save(enrollmentId: string, raw: unknown, actorId: string): Promise<CampMedicalRecord> {
      const record: CampMedicalRecord = { enrollmentId, ...parseMedicalRecord(raw), updatedBy: actorId, updatedAt: now().toISOString() };
      const before = await repository.save(record);
      // Field names only: the log never holds health data.
      await audit.record({
        actorId,
        action: before ? 'update' : 'create',
        entityType: 'camp_medical_record',
        entityId: enrollmentId,
        ...(before && { changedFields: changedFields({ ...before }, { ...record }, ['updatedBy', 'updatedAt']) }),
      });
      return record;
    },
  };
}

export type CampMedicalService = ReturnType<typeof createCampMedicalService>;
