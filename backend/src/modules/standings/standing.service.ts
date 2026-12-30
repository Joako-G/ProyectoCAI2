import { toIsoDate } from '../../shared/date.js';
import type { Membership } from '../memberships/membership.types.js';
import type { DebtNotice } from '../notices/notice.types.js';
import type { AccountMember } from '../payments/account.js';
import type { ActivityPauseSource } from '../payments/activity-pause.repository.js';
import type { FeeBenefitSource } from '../payments/fee-benefit.js';
import type { ClubDate } from '../payments/charge.types.js';
import { dueDateOf } from '../payments/deregistration.js';
import type { DeregistrationSource } from '../payments/deregistration.repository.js';
import { deriveMemberAccount, dueOwedPeriods } from '../payments/member-account.js';
import type { Payment } from '../payments/payment.types.js';
import type { PricingConfig } from '../payments/pricing-config.types.js';
import { earliestTariffPeriod } from '../payments/pricing.js';
import type { StandingRepository } from './standing.repository.js';
import type { DebtorList, DebtorRow, StandingChange, StoredStanding } from './standing.types.js';

/** The slice of a member the section shows; the members service satisfies it as it is. */
export interface StandingMember extends AccountMember {
  memberNumber: string;
  firstName: string;
  lastName: string;
}

// Ports owned by this module; the members, memberships and pricing services, the payments repository and the
// deregistration service satisfy them, as they do for the debt notices.
export interface StandingServiceDeps {
  repository: StandingRepository;
  members: { list(): Promise<StandingMember[]> };
  memberships: { list(): Promise<Membership[]> };
  payments: { list(): Promise<Payment[]> };
  pricing: { get(): Promise<PricingConfig> };
  /** The stored deregistrations that freeze a debt. */
  deregistrations: DeregistrationSource;
  /** The marks of months without activity. Optional: without it every activity fee of an active discipline is owed. */
  activityPauses?: ActivityPauseSource;
  /** The scholarships granted. Optional: without it every member owes every fee. */
  benefits?: FeeBenefitSource;
  /** Where the amount owed and the WhatsApp link come from, so the section prices and links exactly like Avisos. Optional: without it both are empty. */
  notices?: { debtNotices(): Promise<{ rows: readonly DebtNotice[] }> };
  now?: () => Date;
}

/** Newest payment date per member among the payments that are not annulled. */
function lastPaymentDates(payments: readonly Payment[]): Map<string, ClubDate> {
  const latest = new Map<string, ClubDate>();
  for (const payment of payments) {
    if (payment.annulment) continue;
    const known = latest.get(payment.memberId);
    if (known === undefined || payment.paymentDate > known) latest.set(payment.memberId, payment.paymentDate);
  }
  return latest;
}

/**
 * RF-26: stores every active member's account standing with the date it began, and a history of every change.
 * It is a read model for the Morosos section and the history: Cobros, the account, the entrance check and the
 * registration keep deriving the standing live, so the stored one may be stale until the next run. The derivation is the
 * shared `deriveMemberAccount`, the same one the debt notices use, so the two never diverge.
 * Not audited: the audit log has no system actor, and a stored standing is derived state, not a decision by a user.
 */
export function createStandingService({ repository, members, memberships, payments, pricing, deregistrations, activityPauses, benefits, notices, now = () => new Date() }: StandingServiceDeps) {
  return {
    /**
     * One pass over every active member. The deregistration records are read here, after the deregistration step of the
     * same run has written its own, so a member who just reached deregistration is stored as such.
     * Idempotent: a history entry is added only when a member's standing differs from the last one stored for them.
     */
    async evaluate(): Promise<{ evaluatedAt: string; changed: number }> {
      const instant = now();
      const asOf = toIsoDate(instant);
      const [allMembers, history, paid, config, records, pauses, granted] = await Promise.all([members.list(), memberships.list(), payments.list(), pricing.get(), deregistrations.list(), activityPauses?.list() ?? [], benefits?.list() ?? []]);
      const tariffFloor = earliestTariffPeriod(config);
      const lastPaid = lastPaymentDates(paid);

      const derived = new Map<string, StoredStanding>();
      for (const member of allMembers) {
        // An inactive member is out of scope: no entry and no history.
        if (member.status !== 'active') continue;
        const { owed, standing } = deriveMemberAccount(member, { memberships: history, payments: paid, records, activityPauses: pauses, benefits: granted, rules: config, tariffFloor, asOf });
        const dueMonths = dueOwedPeriods(owed, asOf, config.surchargeTiers);
        const openRecord = records.find((record) => record.memberId === member.id && !record.closedOn);
        let since: ClubDate = asOf;
        if (standing === 'debtor' && dueMonths[0]) since = dueDateOf(dueMonths[0], config.surchargeTiers);
        else if (standing === 'deregistered') since = openRecord?.deregisteredOn ?? asOf;
        derived.set(member.id, { standing, since, dueMonths: dueMonths.length, lastPaymentOn: lastPaid.get(member.id) ?? null });
      }

      let added: StandingChange[] = [];
      await repository.apply((current) => {
        const recordedAt = instant.toISOString();
        const nextMembers: Record<string, StoredStanding> = {};
        added = [];
        for (const [memberId, entry] of derived) {
          const stored = current.members[memberId];
          // A member who left and came back is compared with the last standing the history has for them.
          const previous = stored?.standing ?? [...current.history].reverse().find((change) => change.memberId === memberId)?.to ?? null;
          if (entry.standing !== previous) added.push({ memberId, from: previous, to: entry.standing, on: asOf, recordedAt });
          // Up to date has no date to rebuild: it stays the day the run first saw it, until the standing changes.
          nextMembers[memberId] = entry.standing === 'up_to_date' && stored?.standing === 'up_to_date' ? { ...entry, since: stored.since } : entry;
        }
        return { evaluatedAt: recordedAt, members: nextMembers, history: [...current.history, ...added] };
      });
      return { evaluatedAt: instant.toISOString(), changed: added.length };
    },

    /**
     * Debtors and deregistered members as the last run stored them, active ones only, deregistered first and then the
     * oldest `since`. The months, the dates and the last payment are the run's; the amount and the link are read now, from the
     * debt notices, so they are never older than the screen. A debtor who paid since the run (no longer in the debt
     * notices) is hidden right away; a deregistered member stays listed until re-registering, even with the old debt paid.
     */
    async debtors(): Promise<DebtorList> {
      const [data, allMembers, noticeList] = await Promise.all([repository.read(), members.list(), notices?.debtNotices() ?? { rows: [] }]);
      const byId = new Map(allMembers.map((member) => [member.id, member]));
      const noticeOf = new Map(noticeList.rows.map((row) => [row.memberId, row]));
      const rows: DebtorRow[] = [];
      for (const [memberId, stored] of Object.entries(data.members)) {
        const member = byId.get(memberId);
        if (!member || member.status !== 'active' || stored.standing === 'up_to_date') continue;
        const notice = noticeOf.get(memberId);
        if (stored.standing === 'debtor' && !notice) continue;
        rows.push({
          memberId,
          memberNumber: member.memberNumber,
          name: `${member.firstName} ${member.lastName}`,
          standing: stored.standing,
          since: stored.since,
          dueMonths: stored.dueMonths,
          totalOwed: notice?.total ?? 0,
          lastPayment: stored.lastPaymentOn,
          link: notice?.link ?? null,
          recipient: notice?.recipient ?? null,
          recipientName: notice?.recipientName ?? null,
          numberIssue: notice?.numberIssue ?? false,
        });
      }
      const rank = (row: DebtorRow) => (row.standing === 'deregistered' ? 0 : 1);
      rows.sort((a, b) => rank(a) - rank(b) || a.since.localeCompare(b.since) || a.memberNumber.localeCompare(b.memberNumber, 'es', { numeric: true }));
      return { evaluatedAt: data.evaluatedAt, rows };
    },

    // One member's changes, newest first.
    async history(memberId: string): Promise<StandingChange[]> {
      return (await repository.read()).history.filter((change) => change.memberId === memberId).reverse();
    },
  };
}

export type StandingService = ReturnType<typeof createStandingService>;
