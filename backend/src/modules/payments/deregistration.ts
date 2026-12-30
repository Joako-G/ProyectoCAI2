import type { ClubDate } from './charge.types.js';
import { accountStanding, owedConcepts, type AccountMember, type StandingRules } from './account.js';
import type { ActivityPause } from './activity-pause.types.js';
import type { FeeBenefit } from './fee-benefit.js';
import type { DeregistrationRecord, PastDeactivation } from './deregistration.types.js';
import type { Membership } from '../memberships/membership.types.js';
import type { Payment } from './payment.types.js';
import { nextPeriod } from './pricing.js';
import type { Period, SurchargeTier } from './pricing.types.js';
import { lastSurchargeFreeDay } from './standing.js';

/** The frozen month of the member's open record, or undefined when the debt is not frozen. */
export function frozenThroughFor(records: readonly DeregistrationRecord[], memberId: string): Period | undefined {
  return records.find((record) => record.memberId === memberId && !record.closedOn)?.frozenThrough;
}

/**
 * The first month the member can owe again. An open record whose debt a secretary's deactivation ended leaves nothing
 * owed up to its frozen month, so the first one is the month after it; otherwise it is the one `registrationFloor` gives.
 */
export function firstPeriodFor(records: readonly DeregistrationRecord[], memberId: string, tariffFloor: Period): Period {
  const waived = records.find((record) => record.memberId === memberId && !record.closedOn && record.waiver);
  return waived ? nextPeriod(waived.frozenThrough) : registrationFloor(records, memberId, tariffFloor);
}

/**
 * The later of the tariff floor and the month of the member's latest re-registration (the `closedOn` of their latest
 * closed record). The months between a deregistration and that month are never owed. A first registration closes
 * nothing, so a member who never deregistered keeps the tariff floor.
 */
export function registrationFloor(records: readonly DeregistrationRecord[], memberId: string, tariffFloor: Period): Period {
  const closedMonths = records.flatMap((record) => (record.memberId === memberId && record.closedOn ? [record.closedOn.slice(0, 7)] : []));
  return closedMonths.reduce((latest, month) => (month > latest ? month : latest), tariffFloor);
}

/**
 * Whether a deactivation ended a debt that reaches `period` or an earlier month, before the member registered again.
 * Those months were never paid: they are not owed any more, but the member was not up to date in them.
 */
export function hasWaivedDebtThrough(records: readonly DeregistrationRecord[], memberId: string, period: Period): boolean {
  return records.some(
    (record) =>
      record.memberId === memberId &&
      (!record.closedOn || period < record.closedOn.slice(0, 7)) &&
      (record.waiver?.lines.some((line) => line.period <= period) ?? false),
  );
}

/** The member's deactivations, newest first, with the debt each one ended. */
export function pastDeactivationsOf(records: readonly DeregistrationRecord[], memberId: string): PastDeactivation[] {
  return records
    .flatMap(({ memberId: owner, waiver, closedOn }) =>
      owner === memberId && waiver ? [{ on: waiver.on, reason: waiver.reason, lines: waiver.lines, total: waiver.total, returnedOn: closedOn ?? null }] : [],
    )
    .sort((a, b) => b.on.localeCompare(a.on));
}

function daysInMonth(period: Period): number {
  const [year, month] = period.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The first day a month counts toward the standing (see `isDue`): the day after the surcharge-free tier in the
 * month itself, or the first of the next month when no such day exists in it.
 */
export function dueDateOf(period: Period, tiers: readonly SurchargeTier[]): ClubDate {
  const day = Math.max(1, lastSurchargeFreeDay(tiers) + 1);
  return day <= daysInMonth(period) ? `${period}-${String(day).padStart(2, '0')}` : `${nextPeriod(period)}-01`;
}

export interface ReconstructInput {
  member: AccountMember;
  memberships: readonly Membership[];
  payments: readonly Payment[];
  firstPeriod: Period;
  /** The evaluation date. */
  asOf: ClubDate;
  rules: StandingRules;
  /** The marks of months without activity, as `owedConcepts` reads them. */
  activityPauses?: readonly ActivityPause[];
  /** The scholarships granted, as `owedConcepts` reads them. */
  benefits?: readonly FeeBenefit[];
}

/** Whether the payments made by `day` left the member deregistered on it, whatever was paid later. Pure; no I/O. */
export function wasDeregisteredOn(day: ClubDate, { member, memberships, payments, firstPeriod, rules, activityPauses, benefits }: Omit<ReconstructInput, 'asOf'>): boolean {
  const paidByThen = payments.filter((payment) => payment.paymentDate <= day);
  const owed = owedConcepts({ member, memberships, payments: paidByThen, firstPeriod, asOf: day, ...(activityPauses ? { activityPauses } : {}), ...(benefits ? { benefits } : {}) });
  return accountStanding(owed, day, rules) === 'deregistered';
}

/**
 * The date the member's current stretch of deregistration began: the due date on which the count of due, unpaid
 * months reached the threshold and stayed there until `asOf`. Rebuilt from the payment dates, so an evaluation made
 * late (the backend was off, or the member was deregistered before this record existed) still stores the real date.
 * The count only rises on a due date and only falls on a payment date, so those are the only days looked at.
 * Annulled payments are ignored, as everywhere else; an annulment made after the fact therefore moves the date earlier.
 * Falls back to `asOf` when the member is not deregistered on it, where no earlier date can be told. Pure; no I/O.
 */
export function reconstructDeregistrationDate({ member, memberships, payments, firstPeriod, asOf, rules, activityPauses, benefits }: ReconstructInput): ClubDate {
  const events = new Set<ClubDate>([asOf]);
  for (let period = firstPeriod; period <= asOf.slice(0, 7); period = nextPeriod(period)) {
    const due = dueDateOf(period, rules.surchargeTiers);
    if (due <= asOf) events.add(due);
  }
  const mine = payments.filter((payment) => payment.memberId === member.id && !payment.annulment);
  for (const payment of mine) if (payment.paymentDate <= asOf) events.add(payment.paymentDate);

  let since: ClubDate | null = null;
  for (const day of [...events].sort()) {
    if (wasDeregisteredOn(day, { member, memberships, payments: mine, firstPeriod, rules, activityPauses, benefits })) since ??= day;
    else since = null;
  }
  return since ?? asOf;
}
