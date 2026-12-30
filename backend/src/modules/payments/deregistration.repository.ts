import type { Queryable } from '../../database/transaction.js';
import type { ClubDate } from './charge.types.js';
import type { DebtWaiver, DeregistrationRecord } from './deregistration.types.js';

/** What the services that read an account need: the records, open and closed. */
export interface DeregistrationSource {
  /** `client` reads inside the caller's transaction; without it the read is on its own. */
  list(client?: Queryable): Promise<DeregistrationRecord[]>;
}

export interface DeregistrationRepository extends DeregistrationSource {
  /**
   * Adds the record unless the member already has an open one, as one read-check-write unit.
   * Returns whether it was added. A missing file reads as no records.
   */
  openIfAbsent(record: DeregistrationRecord): Promise<boolean>;
  /**
   * Sets `closedOn` on the member's open record, as one read-check-write unit: the re-registration that ends the freeze.
   * Returns whether a record was closed; a member with no open record changes nothing and answers false, so repeating it is safe.
   * Rejects a `closedOn` that is not a date, before touching the file.
   * With `client` the close joins the caller's transaction (it commits or rolls back with it), as the re-registration's does.
   */
  close(memberId: string, closedOn: ClubDate, client?: Queryable): Promise<boolean>;
  /**
   * Deletes the member's open record, for a deregistration that did not happen after all. It is derived state, never a
   * decision by a user, so nothing is lost: a member who is still deregistered is recorded again by the next evaluation.
   */
  discardOpen(memberId: string): Promise<boolean>;
  /**
   * Stores the waiver on the member's open record, or on `record` when there is none, as one atomic step that also
   * settles `openedRecord`. A record already waived is left as it is. Returns whether it was stored.
   */
  waive(record: DeregistrationRecord, waiver: Omit<DebtWaiver, 'openedRecord'>): Promise<boolean>;
  /**
   * Takes the waiver off the member's open record. A record the deactivation had opened goes with it; one the unpaid
   * months had opened stays, marked `keptActive`.
   */
  undoWaiver(memberId: string): Promise<void>;
}
