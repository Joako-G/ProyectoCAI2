import type { CampMedicalRecord } from './camp-medical.types.js';

export interface CampMedicalRepository {
  find(enrollmentId: string): Promise<CampMedicalRecord | undefined>;
  /** Stores the record and answers the one it replaced, as one unit. Throws a `NotFoundError` without its enrollment. */
  save(record: CampMedicalRecord): Promise<CampMedicalRecord | undefined>;
}
