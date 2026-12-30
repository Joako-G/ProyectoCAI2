import { activeDisciplineIdsForPeriod } from '../memberships/membership.period.js';
import type { Membership } from '../memberships/membership.types.js';
import type { ActivityPause } from './activity-pause.types.js';
import { benefitIn, benefitsOf, type FeeBenefit } from './fee-benefit.js';
import type { ChargeConcept, ClubDate } from './charge.types.js';
import type { AccountStanding, OwedPeriod, Payment } from './payment.types.js';
import { nextPeriod } from './pricing.js';
import type { Period, SurchargeTier } from './pricing.types.js';
import { dueDateOf, isDeregistered, isDue } from './standing.js';

/** The slice of a member the derivation needs. */
export interface AccountMember {
  id: string;
  status: 'active' | 'inactive';
  deactivation?: { date: ClubDate; reason?: string };
}

export interface OwedInput {
  member: AccountMember;
  memberships: readonly Membership[];
  /** Any payments; annulled ones and other members' are ignored here. */
  payments: readonly Payment[];
  /**
   * The first month that can be owed: the earliest tariff `effectiveFrom`. A technical floor, because a
   * month without a tariff cannot be priced; it is not a business rule.
   */
  firstPeriod: Period;
  /** Club-local date the account is derived for; its month is the last one that can be owed. */
  asOf: ClubDate;
  /**
   * The month the member's open deregistration record froze the debt at: no later month is owed. Absent when
   * the member has no open record, which leaves the account derived from the history alone.
   */
  frozenThrough?: Period;
  /**
   * The marks of months without activity (any member, any month; only this member's matter). A marked discipline
   * and month owes no activity fee, and the social fee is unaffected. Absent leaves the account derived without marks.
   */
  activityPauses?: readonly Pick<ActivityPause, 'memberId' | 'disciplineId' | 'period'>[];
  /**
   * The scholarships granted (any member; only this member's matter). A fee one covers in full is not owed in its
   * months; a fee covered in part still is, and the charge reduces it. Absent leaves the account derived without them.
   */
  benefits?: readonly FeeBenefit[];
}

/** Stable identity of a concept, used to match what a payment settled against what is owed. */
export function conceptKey(concept: ChargeConcept): string {
  switch (concept.kind) {
    case 'socialFee':
      return `socialFee:${concept.period}`;
    case 'activityFee':
      return `activityFee:${concept.period}:${concept.disciplineId}`;
    // The quantity is part of it: a retry asking for another number of classes is a different request.
    case 'classPass':
      return `classPass:${concept.period}:${concept.disciplineId}:${concept.quantity}`;
    default:
      return concept.kind;
  }
}

/** Keys of the member's marked activity fees, as `activityFee` concept keys, so they compare with owed and settled ones. */
export function pausedKeys(pauses: OwedInput['activityPauses'], memberId: string): Set<string> {
  const keys = new Set<string>();
  for (const pause of pauses ?? []) {
    if (pause.memberId === memberId) keys.add(conceptKey({ kind: 'activityFee', period: pause.period, disciplineId: pause.disciplineId }));
  }
  return keys;
}

/**
 * Keys of the social and activity fees settled by the member's non-annulled payments. Classes settle the month they
 * replace: each class line settles its own discipline's activity fee, and the registration made by class settles the
 * social fee. Without this the member would show up owing a month the club already charged.
 */
export function settledKeys(payments: readonly Payment[], memberId: string): Set<string> {
  const keys = new Set<string>();
  for (const payment of payments) {
    if (payment.memberId !== memberId || payment.annulment) continue;
    if (payment.registration?.byClass) keys.add(conceptKey({ kind: 'socialFee', period: payment.registration.enrollmentDate.slice(0, 7) }));
    // Built through conceptKey, the single definition of a concept's identity, so settled and owed keys always match.
    for (const line of payment.lines) {
      if (line.kind === 'socialFee') keys.add(conceptKey({ kind: 'socialFee', period: line.period }));
      // The line type allows no disciplineId, but the repository rejects stored activity lines without one, so a valid file never skips here.
      else if ((line.kind === 'activityFee' || line.kind === 'classPass') && line.disciplineId) {
        keys.add(conceptKey({ kind: 'activityFee', period: line.period, disciplineId: line.disciplineId }));
      }
    }
  }
  return keys;
}

/**
 * Unpaid concepts per month, oldest first. A month owes one social fee when the member had at least one
 * active discipline in it, plus one activity fee per such discipline. Months before `firstPeriod`, after
 * the as-of month, after the frozen month or after an inactive member's deactivation month are not owed.
 * An activity fee marked as a month without activity is not owed; its social fee still is. A fee a scholarship covers in
 * full is not owed either. Pure; no I/O.
 */
export function owedConcepts({ member, memberships, payments, firstPeriod, asOf, frozenThrough, activityPauses, benefits }: OwedInput): OwedPeriod[] {
  let lastPeriod = asOf.slice(0, 7);
  if (frozenThrough !== undefined && frozenThrough < lastPeriod) lastPeriod = frozenThrough;
  // Only a currently inactive member is capped: a reactivated one may still carry the old deactivation.
  if (member.status === 'inactive' && member.deactivation) {
    const deactivatedIn = member.deactivation.date.slice(0, 7);
    if (deactivatedIn < lastPeriod) lastPeriod = deactivatedIn;
  }
  const settled = settledKeys(payments, member.id);
  const paused = pausedKeys(activityPauses, member.id);
  const own = benefitsOf(benefits ?? [], member.id);
  const owed: OwedPeriod[] = [];
  for (let period = firstPeriod; period <= lastPeriod; period = nextPeriod(period)) {
    const disciplineIds = activeDisciplineIdsForPeriod(memberships, member.id, period);
    if (disciplineIds.length === 0) continue;
    const waives = benefitIn(own, period)?.waives;
    const due: OwedPeriod['concepts'] = [
      { kind: 'socialFee', period },
      ...disciplineIds.map((disciplineId) => ({ kind: 'activityFee' as const, period, disciplineId })),
    ];
    const concepts = due.filter((concept) => !waives?.[concept.kind] && !settled.has(conceptKey(concept)) && !paused.has(conceptKey(concept)));
    if (concepts.length > 0) owed.push({ period, concepts });
  }
  return owed;
}

/** The slice of the pricing configuration the standing depends on. */
export interface StandingRules {
  surchargeTiers: readonly SurchargeTier[];
  deregistrationThreshold: number;
}

/**
 * Up to date with no due unpaid month, debtor below the deregistration threshold, deregistered from it on.
 * Only months already due count: past ones, and the current one from the day after the surcharge-free tier.
 * Owed months that are not due yet stay in the list so they can still be paid.
 * A frozen debt (an open deregistration record) is deregistered whatever is still owed, even nothing.
 */
export function accountStanding(owed: readonly OwedPeriod[], asOf: ClubDate, rules: StandingRules, frozen = false): AccountStanding {
  if (frozen) return 'deregistered';
  const dueMonths = new Set(owed.filter((entry) => isDue(entry.period, asOf, rules.surchargeTiers)).map((entry) => entry.period)).size;
  if (dueMonths === 0) return 'up_to_date';
  return isDeregistered(dueMonths, rules.deregistrationThreshold) ? 'deregistered' : 'debtor';
}

/**
 * Splits the owed months into those already due and the one not yet due (the current month before its due day).
 * Months are counted, not concepts: several concepts of one month are one month.
 */
export function dueSummary(
  owed: readonly OwedPeriod[],
  asOf: ClubDate,
  tiers: readonly SurchargeTier[],
): { dueMonthCount: number; upcoming: { period: Period; dueDate: ClubDate } | null } {
  const notDue = owed.find((entry) => !isDue(entry.period, asOf, tiers));
  return {
    dueMonthCount: new Set(owed.filter((entry) => isDue(entry.period, asOf, tiers)).map((entry) => entry.period)).size,
    upcoming: notDue ? { period: notDue.period, dueDate: dueDateOf(notDue.period, tiers) } : null,
  };
}

/** The standing of one member's account: the unpaid concepts folded into up to date, debtor or deregistered. */
export function memberStanding(input: OwedInput, rules: StandingRules): AccountStanding {
  return accountStanding(owedConcepts(input), input.asOf, rules, input.frozenThrough !== undefined);
}
