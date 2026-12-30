import type { Membership } from '../memberships/membership.types.js';
import { accountStanding, owedConcepts, type AccountMember, type StandingRules } from './account.js';
import type { ActivityPause } from './activity-pause.types.js';
import type { FeeBenefit } from './fee-benefit.js';
import type { ClubDate } from './charge.types.js';
import { firstPeriodFor, frozenThroughFor } from './deregistration.js';
import type { DeregistrationRecord } from './deregistration.types.js';
import type { AccountStanding, OwedPeriod, Payment } from './payment.types.js';
import type { Period, SurchargeTier } from './pricing.types.js';
import { isDue } from './standing.js';

/** Everything the account of any member is derived from, read once and shared by every member of a pass. */
export interface AccountSources {
  memberships: readonly Membership[];
  payments: readonly Payment[];
  /** The deregistration records, open and closed. */
  records: readonly DeregistrationRecord[];
  activityPauses: readonly ActivityPause[];
  /** The scholarships granted, any member's. */
  benefits: readonly FeeBenefit[];
  rules: StandingRules;
  /** The earliest tariff month: the technical floor of what can be owed. */
  tariffFloor: Period;
  asOf: ClubDate;
}

export interface DerivedAccount {
  owed: OwedPeriod[];
  standing: AccountStanding;
  /** The month the open deregistration record froze the debt at, when there is one. */
  frozenThrough: Period | undefined;
}

/**
 * The owed months and the standing of one member, derived exactly as the account, the entrance check and the debt
 * notices derive them: the deregistration records give the freeze and the first month that can be owed again.
 * Shared so the stored standing of RF-26 and the live standings never diverge. Pure; no I/O.
 */
export function deriveMemberAccount(member: AccountMember, { memberships, payments, records, activityPauses, benefits, rules, tariffFloor, asOf }: AccountSources): DerivedAccount {
  const frozenThrough = frozenThroughFor(records, member.id);
  const owed = owedConcepts({
    member,
    memberships,
    payments,
    firstPeriod: firstPeriodFor(records, member.id, tariffFloor),
    asOf,
    activityPauses,
    benefits,
    ...(frozenThrough ? { frozenThrough } : {}),
  });
  return { owed, standing: accountStanding(owed, asOf, rules, frozenThrough !== undefined), frozenThrough };
}

/** The owed months that count toward the standing on `asOf`: due ones only, oldest first. */
export function dueOwedPeriods(owed: readonly OwedPeriod[], asOf: ClubDate, tiers: readonly SurchargeTier[]): Period[] {
  return owed.filter((entry) => isDue(entry.period, asOf, tiers)).map((entry) => entry.period);
}
