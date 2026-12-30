import { toIsoDate } from '../../shared/date.js';
import type { Membership } from '../memberships/membership.types.js';
import { memberStanding, type AccountMember } from '../payments/account.js';
import type { ActivityPauseSource } from '../payments/activity-pause.repository.js';
import type { FeeBenefitSource } from '../payments/fee-benefit.js';
import { firstPeriodFor, frozenThroughFor } from '../payments/deregistration.js';
import type { DeregistrationSource } from '../payments/deregistration.repository.js';
import { earliestTariffPeriod } from '../payments/pricing.js';
import type { Payment } from '../payments/payment.types.js';
import type { PricingConfig } from '../payments/pricing-config.types.js';
import type { MemberSummary } from './member-summary.types.js';

// Ports owned by this module; the members, memberships and pricing services and the payments repository satisfy them.
// The summary also counts the members that have no consent (RNF-09), whatever their status.
type SummaryMember = AccountMember & { consent?: unknown };

export interface MemberSummaryServiceDeps {
  members: { list(): Promise<SummaryMember[]> };
  memberships: { list(): Promise<Membership[]> };
  payments: { list(): Promise<Payment[]> };
  pricing: { get(): Promise<PricingConfig> };
  /** The stored deregistrations that freeze a debt. Optional: without it every standing is derived from the history alone. */
  deregistrations?: DeregistrationSource;
  /** The marks of months without activity. Optional: without it every activity fee of an active discipline is owed. */
  activityPauses?: ActivityPauseSource;
  /** The scholarships granted. Optional: without it every member owes every fee. */
  benefits?: FeeBenefitSource;
  now?: () => Date;
}

export function createMemberSummaryService({ members, memberships, payments, pricing, deregistrations, activityPauses, benefits, now = () => new Date() }: MemberSummaryServiceDeps) {
  return {
    // Standing is derived for active members only, the same way the debt notices do. Each source is read once.
    async summary(): Promise<MemberSummary> {
      const asOf = toIsoDate(now());
      const [allMembers, history, paid, config, records, pauses, granted] = await Promise.all([members.list(), memberships.list(), payments.list(), pricing.get(), deregistrations?.list() ?? [], activityPauses?.list() ?? [], benefits?.list() ?? []]);
      const firstPeriod = earliestTariffPeriod(config);

      const ids: MemberSummary['ids'] = { upToDate: [], debtors: [], overdue: [] };
      let inactive = 0;
      let withoutConsent = 0;
      for (const member of allMembers) {
        if (!member.consent) withoutConsent += 1;
        if (member.status !== 'active') {
          inactive += 1;
          continue;
        }
        const frozenThrough = frozenThroughFor(records, member.id);
        const standing = memberStanding({ member, memberships: history, payments: paid, firstPeriod: firstPeriodFor(records, member.id, firstPeriod), asOf, activityPauses: pauses, benefits: granted, ...(frozenThrough ? { frozenThrough } : {}) }, config);
        if (standing === 'up_to_date') ids.upToDate.push(member.id);
        else if (standing === 'debtor') ids.debtors.push(member.id);
        else ids.overdue.push(member.id);
      }

      return {
        active: ids.upToDate.length + ids.debtors.length + ids.overdue.length,
        inactive,
        upToDate: ids.upToDate.length,
        debtors: ids.debtors.length,
        overdue: ids.overdue.length,
        withoutConsent,
        ids,
      };
    },
  };
}

export type MemberSummaryService = ReturnType<typeof createMemberSummaryService>;
