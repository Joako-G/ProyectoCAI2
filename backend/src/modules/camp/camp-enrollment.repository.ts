import type { CampEnrollment } from './camp-enrollment.types.js';

/** The unit of work of one enrollment write: it commits or rolls back as a whole. */
export interface CampEnrollmentTransaction {
  /** Serializes the writes of one DNI, so two overlapping enrollments cannot both pass the check. */
  lockDni(dni: string): Promise<void>;
  listByDni(dni: string): Promise<CampEnrollment[]>;
  /** Locks the enrollment for a change; undefined when there is no such enrollment. */
  lockById(id: string): Promise<CampEnrollment | undefined>;
  /** Whether the locked enrollment has a charge that was not annulled. */
  hasLiveCharge(enrollmentId: string): Promise<boolean>;
  insert(enrollment: CampEnrollment): Promise<void>;
  /** Stores the data of an existing enrollment. The consent and the creation are never rewritten. */
  update(enrollment: CampEnrollment): Promise<void>;
}

export interface CampEnrollmentRepository {
  list(): Promise<CampEnrollment[]>;
  find(id: string): Promise<CampEnrollment | undefined>;
  inTransaction<R>(work: (tx: CampEnrollmentTransaction) => Promise<R>): Promise<R>;
}
