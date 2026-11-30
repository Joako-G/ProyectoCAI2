import type { Period } from './pricing.types.js';

/**
 * A secretary's mark that a member did not use a discipline in a month: that month owes the social fee but not the
 * discipline's activity fee (docs/club-member-agreement.md). One mark per member, discipline and month, always made
 * by hand and only during the month itself; the entrance log never infers one.
 */
export interface ActivityPause {
  id: string;
  memberId: string;
  disciplineId: string;
  period: Period;
  /** The signed-in user who marked it. */
  markedBy: string;
  /** ISO instant. */
  markedAt: string;
}
