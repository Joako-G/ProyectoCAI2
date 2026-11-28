import type { ClubDate } from './charge.types.js';
import type { Period } from './pricing.types.js';

/**
 * A member reaching deregistration. While it is open the debt is frozen: the months up to `frozenThrough`
 * stay owed and no later month accrues, whatever is paid (docs/team-handoff.md, "Old debt on re-registration").
 * At most one record per member is open; re-registration closes it by setting `closedOn`.
 */
export interface DeregistrationRecord {
  memberId: string;
  /** The due date on which the member reached the deregistration threshold. */
  deregisteredOn: ClubDate;
  /** The last owed month: the month of `deregisteredOn`. */
  frozenThrough: Period;
  /** ISO instant the evaluation wrote the record; may be well after `deregisteredOn`. */
  recordedAt: string;
  /** Set when the member re-registers, which ends the freeze. Absent or null while open. */
  closedOn?: ClubDate | null;
}
