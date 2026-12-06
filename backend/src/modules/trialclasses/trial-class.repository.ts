import type { TrialClass, TrialClassAnnulment } from './trial-class.types.js';

/**
 * The unit of work of one charge or annulment. Everything it does belongs to ONE database transaction: the checks, the
 * receipt number and the insert either all commit or none does.
 */
export interface TrialClassTransaction {
  /** Serializes the charges of one person in one discipline: waits for any other transaction holding them, then holds until the end. */
  lockPerson(dni: string, disciplineId: string): Promise<void>;
  /** The live (not annulled) trial class that was charged with this idempotency key. */
  findByRequestId(requestId: string): Promise<TrialClass | undefined>;
  /** How many live trial classes this person has in the discipline. */
  countLive(dni: string, disciplineId: string): Promise<number>;
  /** Takes the next number of the shared receipt series; it is returned to the series if the transaction rolls back. */
  nextReceiptNumber(): Promise<number>;
  /** Stores the trial class. Throws a `ConflictError` when its request id already belongs to another live one. */
  insert(trialClass: TrialClass): Promise<void>;
  /** Locks the trial class for an annulment; undefined when there is no such trial class. */
  lockForAnnulment(id: string): Promise<TrialClass | undefined>;
  /** Records the annulment on the trial class and answers it. */
  annul(id: string, annulment: TrialClassAnnulment): Promise<TrialClass>;
}

export interface TrialClassRepository {
  /** Every trial class, in the order they were stored. None reads as an empty list. */
  list(): Promise<TrialClass[]>;
  /** Runs `work` in one transaction: it commits when `work` returns and rolls back everything when it throws. */
  inTransaction<R>(work: (tx: TrialClassTransaction) => Promise<R>): Promise<R>;
}
