import type { CampMedicalRecord } from './camp-medical.types.js';

export interface CampMedicalRepository {
  find(enrollmentId: string): Promise<CampMedicalRecord | undefined>;
  /**
   * Stores the record and answers the one it replaced, as one unit. Throws a `NotFoundError` without its enrollment and a
   * `ConflictError` when its record was purged.
   */
  save(record: CampMedicalRecord): Promise<CampMedicalRecord | undefined>;
  /**
   * Deletes the records of the enrollments that start from `from` to `to` (inclusive, `YYYY-MM-DD`) and marks those
   * enrollments as purged at `at`, as one unit. Answers how many it deleted.
   */
  purge(from: string, to: string, at: string): Promise<number>;
}
