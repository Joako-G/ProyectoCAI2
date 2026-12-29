import type { CampCharge, CampChargeAnnulment } from './camp-charge.types.js';
import type { CampEnrollment } from './camp-enrollment.types.js';

/**
 * The unit of work of one charge or annulment. Everything it does belongs to ONE database transaction: the checks, the
 * receipt number and the insert either all commit or none does.
 */
export interface CampChargeTransaction {
  /**
   * Locks the enrollment until the end, so two charges of it wait for each other and its modality and dates cannot
   * change meanwhile. Undefined when there is no such enrollment.
   */
  lockEnrollment(id: string): Promise<CampEnrollment | undefined>;
  /** The live (not annulled) charge made with this idempotency key. */
  findByRequestId(requestId: string): Promise<CampCharge | undefined>;
  hasLiveCharge(enrollmentId: string): Promise<boolean>;
  /** Takes the next number of the shared receipt series; it is returned to the series if the transaction rolls back. */
  nextReceiptNumber(): Promise<number>;
  /** Stores the charge. Throws a `ConflictError` when its request id already belongs to another live one. */
  insert(charge: CampCharge): Promise<void>;
  /** Locks the charge for an annulment; undefined when there is no such charge. */
  lockForAnnulment(id: string): Promise<CampCharge | undefined>;
  /** Records the annulment on the charge and answers it. */
  annul(id: string, annulment: CampChargeAnnulment): Promise<CampCharge>;
}

export interface CampChargeRepository {
  /** Every charge, in the order they were stored. */
  list(): Promise<CampCharge[]>;
  find(id: string): Promise<CampCharge | undefined>;
  /** Runs `work` in one transaction: it commits when `work` returns and rolls back everything when it throws. */
  inTransaction<R>(work: (tx: CampChargeTransaction) => Promise<R>): Promise<R>;
}
