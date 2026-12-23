import { NotFoundError } from '../../shared/errors.js';
import { changedFields } from '../audit/audit.fields.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import type { CampMedicalRepository } from './camp-medical.repository.js';
import type { CampMedicalRecord } from './camp-medical.types.js';
import { parseMedicalRecord } from './camp-medical.validation.js';

export interface CampMedicalServiceDeps {
  repository: CampMedicalRepository;
  enrollments: { find(id: string): Promise<unknown> };
  audit: AuditRecorder;
  now?: () => Date;
}

export function createCampMedicalService({ repository, enrollments, audit, now = () => new Date() }: CampMedicalServiceDeps) {
  return {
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
