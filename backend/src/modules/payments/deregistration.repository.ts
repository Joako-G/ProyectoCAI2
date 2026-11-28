import type { DeregistrationRecord } from './deregistration.types.js';

/** What the services that read an account need: the records, open and closed. */
export interface DeregistrationSource {
  list(): Promise<DeregistrationRecord[]>;
}

export interface DeregistrationRepository extends DeregistrationSource {
  /**
   * Adds the record unless the member already has an open one, as one read-check-write unit.
   * Returns whether it was added. A missing file reads as no records.
   */
  openIfAbsent(record: DeregistrationRecord): Promise<boolean>;
}
