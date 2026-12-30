import type { Membership } from '../memberships/membership.types.js';
import { owedConcepts, type AccountMember } from '../payments/account.js';
import type { ActivityPauseSource } from '../payments/activity-pause.repository.js';
import type { FeeBenefitSource } from '../payments/fee-benefit.js';
import { firstPeriodFor, frozenThroughFor, hasWaivedDebtThrough } from '../payments/deregistration.js';
import type { DeregistrationSource } from '../payments/deregistration.repository.js';
import type { PaymentRepository } from '../payments/payment.repository.js';
import { earliestTariffPeriod } from '../payments/pricing.js';
import type { PricingConfig } from '../payments/pricing-config.types.js';
import type { StandingSource } from './report.types.js';

export interface AccountStandingDeps {
  members: { list(): Promise<AccountMember[]> };
  memberships: { list(): Promise<Membership[]> };
  payments: Pick<PaymentRepository, 'list'>;
  pricing: { get(): Promise<PricingConfig> };
  /** Optional, as for the other account readers: without it no debt is frozen. */
  deregistrations?: DeregistrationSource;
  /** Optional, as for the other account readers: without it every activity fee of an active discipline is owed. */
  activityPauses?: ActivityPauseSource;
  /** The scholarships granted. Optional: without it every member owes every fee. */
  benefits?: FeeBenefitSource;
}

/**
 * RF-19 "al día" from the member accounts: active, not deregistered in or before the month, and owing nothing
 * (social fee and every discipline) through that month, as the payments stand today. Later months never count.
 */
export function createAccountStandingSource({ members, memberships, payments, pricing, deregistrations, activityPauses, benefits }: AccountStandingDeps): StandingSource {
  return {
    async upToDate(period) {
      const [allMembers, history, paid, config, records, pauses, granted] = await Promise.all([members.list(), memberships.list(), payments.list(), pricing.get(), deregistrations?.list() ?? [], activityPauses?.list() ?? [], benefits?.list() ?? []]);
      const tariffFloor = earliestTariffPeriod(config);

      const isUpToDate = (member: AccountMember) => {
        if (member.status !== 'active') return false;
        const frozenThrough = frozenThroughFor(records, member.id);
        if (frozenThrough !== undefined && frozenThrough <= period) return false;
        // A debt ended by a deactivation is not owed any more, but those months were never paid.
        if (hasWaivedDebtThrough(records, member.id, period)) return false;
        const owed = owedConcepts({
          member,
          memberships: history,
          payments: paid,
          firstPeriod: firstPeriodFor(records, member.id, tariffFloor),
          // Only the month matters: it caps what is owed at the month asked for.
          asOf: `${period}-01`,
          activityPauses: pauses,
          benefits: granted,
        });
        return owed.length === 0;
      };
      return new Set(allMembers.filter(isUpToDate).map((member) => member.id));
    },
  };
}
