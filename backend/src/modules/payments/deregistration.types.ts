import type { ChargeLine, ClubDate } from './charge.types.js';
import type { Money, Period } from './pricing.types.js';

/**
 * The debt a deactivation ended, by a secretary ("Dar de baja") or by the daily check: what the member owed that day,
 * kept for good and never collected. The member comes back paying only the enrollment and the month's fees.
 */
export interface DebtWaiver {
  /** The day and the reason of the deactivation, which the member itself loses when reactivated. */
  on: ClubDate;
  reason: string;
  waivedBy: string;
  /** Whether the deactivation opened the record; false when the unpaid months had already opened it. */
  openedRecord: boolean;
  /** What was owed, priced as on that day. Empty, with a zero total, for a member who owed nothing. */
  lines: ChargeLine[];
  total: Money;
}

/** One deactivation as the member's record shows it. `returnedOn` is null until the member registers again. */
export type PastDeactivation = Pick<DebtWaiver, 'on' | 'reason' | 'lines' | 'total'> & { returnedOn: ClubDate | null };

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
  /** Set when the member was deactivated: nothing up to `frozenThrough` is owed any more. */
  waiver?: DebtWaiver;
  /** A secretary undid the deactivation: the member stays active, owing the debt, and the daily check leaves them alone. */
  keptActive?: true;
}
