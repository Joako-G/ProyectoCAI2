import type { Queryable } from '../../database/transaction.js';
import { toIsoDate } from '../../shared/date.js';
import type { Membership } from '../memberships/membership.types.js';
import type { AccountMember } from './account.js';
import { firstPeriodFor, reconstructDeregistrationDate, wasDeregisteredOn } from './deregistration.js';
import type { FeeBenefitSource } from './fee-benefit.js';
import { deriveMemberAccount } from './member-account.js';
import type { DeregistrationRepository } from './deregistration.repository.js';
import type { ActivityPauseSource } from './activity-pause.repository.js';
import type { DeregistrationRecord } from './deregistration.types.js';
import type { Payment } from './payment.types.js';
import type { PricingConfig } from './pricing-config.types.js';
import { earliestTariffPeriod } from './pricing.js';

// Ports owned by this module; the members, memberships and pricing services and the payments repository satisfy them.
export interface DeregistrationServiceDeps {
  repository: DeregistrationRepository;
  members: { list(): Promise<AccountMember[]> };
  memberships: { list(): Promise<Membership[]> };
  payments: { list(): Promise<Payment[]> };
  pricing: { get(): Promise<PricingConfig> };
  /** The marks of months without activity. Optional: without it every activity fee of an active discipline is owed. */
  activityPauses?: ActivityPauseSource;
  /** The scholarships granted. Optional: without it every member owes every fee. */
  benefits?: FeeBenefitSource;
  now?: () => Date;
}

/**
 * Turns "this member is deregistered" into a stored fact. The standing alone is derived from the unpaid months, so
 * paying one old month would bring a deregistered member back; the record keeps the debt frozen from the day it is made.
 * Not audited: the audit log has no system actor, and a record is derived state, not a decision by a user.
 */
export function createDeregistrationService({ repository, members, memberships, payments, pricing, activityPauses, benefits, now = () => new Date() }: DeregistrationServiceDeps) {
  const readSources = () => Promise.all([members.list(), memberships.list(), payments.list(), pricing.get(), repository.list(), activityPauses?.list() ?? [], benefits?.list() ?? []]);

  // Records the members of `candidates` who are deregistered by the history and have no open record. Idempotent:
  // the repository refuses a second open record, so two overlapping runs cannot write one twice.
  async function evaluateAmong(pick: (member: AccountMember) => boolean): Promise<DeregistrationRecord[]> {
    const asOf = toIsoDate(now());
    const [allMembers, history, paid, config, existing, pauses, granted] = await readSources();
    const firstPeriod = earliestTariffPeriod(config);
    const alreadyOpen = new Set(existing.filter((record) => !record.closedOn).map((record) => record.memberId));
    const recorded: DeregistrationRecord[] = [];
    for (const member of allMembers) {
      if (member.status !== 'active' || alreadyOpen.has(member.id) || !pick(member)) continue;
      // Months spent deregistered before a re-registration are never owed, so they cannot deregister the member again.
      const floor = firstPeriodFor(existing, member.id, firstPeriod);
      // The shared derivation, as the notices and the stored standings use it; a member with an open record never gets here.
      const { standing } = deriveMemberAccount(member, { memberships: history, payments: paid, records: existing, activityPauses: pauses, benefits: granted, rules: config, tariffFloor: firstPeriod, asOf });
      if (standing !== 'deregistered') continue;
      const deregisteredOn = reconstructDeregistrationDate({ member, memberships: history, payments: paid, firstPeriod: floor, asOf, rules: config, activityPauses: pauses, benefits: granted });
      const record: DeregistrationRecord = {
        memberId: member.id,
        deregisteredOn,
        frozenThrough: deregisteredOn.slice(0, 7),
        recordedAt: now().toISOString(),
        closedOn: null,
      };
      if (await repository.openIfAbsent(record)) recorded.push(record);
    }
    return recorded;
  }

  /**
   * Takes back the member's deregistration when a scholarship granted since covers the debt behind it: judged on the day
   * it was recorded, with only what had been paid by then, so later payments still cannot free anyone from the freeze.
   * Then evaluates the member again, because the debt left, or brought back by an annulled scholarship, may deregister them.
   */
  async function reviewMember(memberId: string): Promise<void> {
    const [allMembers, history, paid, config, existing, pauses, granted] = await readSources();
    const member = allMembers.find((candidate) => candidate.id === memberId);
    const open = existing.find((record) => record.memberId === memberId && !record.closedOn);
    if (member && open) {
      const firstPeriod = firstPeriodFor(existing, memberId, earliestTariffPeriod(config));
      const mine = paid.filter((payment) => payment.memberId === memberId && !payment.annulment);
      const stands = wasDeregisteredOn(open.deregisteredOn, { member, memberships: history, payments: mine, firstPeriod, rules: config, activityPauses: pauses, benefits: granted });
      if (!stands) await repository.discardOpen(memberId);
    }
    await evaluateAmong((candidate) => candidate.id === memberId);
  }

  return {
    reviewMember,
    list: (client?: Queryable) => repository.list(client),
    // Ends the member's freeze on the registration date; false when there was nothing open to end. With `client` it
    // joins the caller's transaction, so a re-registration's payment and its close commit or roll back together.
    close: (memberId: string, closedOn: string, client?: Queryable): Promise<boolean> => repository.close(memberId, closedOn, client),
    // Every active member; what the daily job and a manual run call.
    async evaluate(): Promise<{ recorded: DeregistrationRecord[] }> {
      return { recorded: await evaluateAmong(() => true) };
    },
    // One member, for the moment before a payment changes what they owe: it must not let them escape the freeze.
    evaluateMember: (memberId: string): Promise<DeregistrationRecord[]> => evaluateAmong((member) => member.id === memberId),
  };
}

export type DeregistrationService = ReturnType<typeof createDeregistrationService>;
