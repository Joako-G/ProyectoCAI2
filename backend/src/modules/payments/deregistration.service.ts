import type { Queryable } from '../../database/transaction.js';
import { toIsoDate } from '../../shared/date.js';
import type { Membership } from '../memberships/membership.types.js';
import type { AccountMember } from './account.js';
import { calculateCharge } from './charge.js';
import { firstPeriodFor, reconstructDeregistrationDate, wasDeregisteredOn } from './deregistration.js';
import type { ClubDate } from './charge.types.js';
import { benefitsOf, type FeeBenefitSource } from './fee-benefit.js';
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
  /** Makes a member inactive in the members module, on `date`. Optional: without it no check deactivates anyone. */
  deactivate?: (memberId: string, deactivation: { date: ClubDate; reason: string }) => Promise<unknown>;
  now?: () => Date;
}

/** The reason the member's record and the history show for a deactivation no person made. */
export const UNPAID_DEACTIVATION_REASON = 'Falta de pago (baja automática)';

/**
 * Turns "this member is deregistered" into a stored fact. The standing alone is derived from the unpaid months, so
 * paying one old month would bring a deregistered member back; the record keeps the debt frozen from the day it is made.
 * Not audited: the audit log has no system actor, and a record is derived state, not a decision by a user.
 */
export function createDeregistrationService({ repository, members, memberships, payments, pricing, activityPauses, benefits, deactivate, now = () => new Date() }: DeregistrationServiceDeps) {
  type Sources = Awaited<ReturnType<typeof readSources>>;

  /** The record of a member the unpaid months deregister as of `asOf`, or undefined when they do not. */
  function recordFor(member: AccountMember, [, history, paid, config, existing, pauses, granted]: Sources, asOf: ClubDate): DeregistrationRecord | undefined {
    const firstPeriod = earliestTariffPeriod(config);
    // The shared derivation, as the notices and the stored standings use it; a member with an open record never gets here.
    const { standing } = deriveMemberAccount(member, { memberships: history, payments: paid, records: existing, activityPauses: pauses, benefits: granted, rules: config, tariffFloor: firstPeriod, asOf });
    if (standing !== 'deregistered') return undefined;
    // Months spent deregistered before a re-registration are never owed, so they cannot deregister the member again.
    const floor = firstPeriodFor(existing, member.id, firstPeriod);
    const deregisteredOn = reconstructDeregistrationDate({ member, memberships: history, payments: paid, firstPeriod: floor, asOf, rules: config, activityPauses: pauses, benefits: granted });
    return { memberId: member.id, deregisteredOn, frozenThrough: deregisteredOn.slice(0, 7), recordedAt: now().toISOString(), closedOn: null };
  }

  const readSources = () => Promise.all([members.list(), memberships.list(), payments.list(), pricing.get(), repository.list(), activityPauses?.list() ?? [], benefits?.list() ?? []]);

  // Records the members of `candidates` who are deregistered by the history and have no open record. Idempotent:
  // the repository refuses a second open record, so two overlapping runs cannot write one twice.
  async function evaluateAmong(pick: (member: AccountMember) => boolean): Promise<DeregistrationRecord[]> {
    const asOf = toIsoDate(now());
    const sources = await readSources();
    const [allMembers, , , , existing] = sources;
    const alreadyOpen = new Set(existing.filter((record) => !record.closedOn).map((record) => record.memberId));
    const recorded: DeregistrationRecord[] = [];
    for (const member of allMembers) {
      if (member.status !== 'active' || alreadyOpen.has(member.id) || !pick(member)) continue;
      const record = recordFor(member, sources, asOf);
      if (record && await repository.openIfAbsent(record)) recorded.push(record);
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
    // A deactivation already ended that debt, which no scholarship takes back.
    if (open?.waiver) return;
    if (member && open) {
      const firstPeriod = firstPeriodFor(existing, memberId, earliestTariffPeriod(config));
      const mine = paid.filter((payment) => payment.memberId === memberId && !payment.annulment);
      const stands = wasDeregisteredOn(open.deregisteredOn, { member, memberships: history, payments: mine, firstPeriod, rules: config, activityPauses: pauses, benefits: granted });
      if (!stands) await repository.discardOpen(memberId);
    }
    await evaluateAmong((candidate) => candidate.id === memberId);
  }

  /**
   * Ends what a deactivated member owes: the debt of that day is written down on their open record and never collected.
   * It is worked out as of the deactivation, so running it later (a member deactivated before this rule, or when the
   * first attempt failed) stores the same debt. Repeating it changes nothing.
   */
  async function waiveDebtOf(memberId: string, actorId: string): Promise<void> {
    const sources = await readSources();
    const [allMembers, history, paid, config, existing, pauses, granted] = sources;
    const member = allMembers.find((candidate) => candidate.id === memberId);
    if (member?.status !== 'inactive' || !member.deactivation) return;
    const { date: on, reason = '' } = member.deactivation;
    // As the member stood that day, still active. If the unpaid months had already deregistered them and no check had
    // recorded it yet, that comes first: the debt had stopped growing then.
    const then: AccountMember = { id: member.id, status: 'active' };
    let records = existing;
    if (!records.some((record) => record.memberId === memberId && !record.closedOn)) {
      const missed = recordFor(then, sources, on);
      if (missed) {
        await repository.openIfAbsent(missed);
        records = [...records, missed];
      }
    }
    const { owed } = deriveMemberAccount(then, { memberships: history, payments: paid, records, activityPauses: pauses, benefits: granted, rules: config, tariffFloor: earliestTariffPeriod(config), asOf: on });
    const concepts = owed.flatMap((entry) => entry.concepts);
    const { lines, total } = concepts.length === 0
      ? { lines: [], total: 0 }
      : calculateCharge({ tariffs: config.tariffs, surchargeTiers: config.surchargeTiers, prorationRule: config.prorationRule, classPassRule: config.classPassRule, paymentDate: on, concepts, benefits: benefitsOf(granted, memberId) });
    await repository.waive({ memberId, deregisteredOn: on, frozenThrough: on.slice(0, 7), recordedAt: now().toISOString(), closedOn: null }, { on, reason, waivedBy: actorId, lines, total });
  }

  return {
    reviewMember,
    waiveDebtOf,
    /**
     * Deactivates every active member the unpaid months deregistered (RF-26), as of the day they reached the limit, with
     * the same outcome as a secretary's deactivation: the debt is written down and never collected. It skips the members
     * who came back and have not registered again yet, and the ones a secretary decided to keep. Each member is on their
     * own: one that fails is logged and tried again by the next check.
     */
    async deactivateUnpaid(): Promise<{ deactivated: string[] }> {
      const deactivated: string[] = [];
      if (!deactivate) return { deactivated };
      const [records, allMembers] = await Promise.all([repository.list(), members.list()]);
      const active = new Set(allMembers.filter((member) => member.status === 'active').map((member) => member.id));
      for (const { memberId, deregisteredOn, closedOn, waiver, keptActive } of records) {
        if (closedOn || waiver || keptActive || !active.has(memberId)) continue;
        try {
          await deactivate(memberId, { date: deregisteredOn, reason: UNPAID_DEACTIVATION_REASON });
          deactivated.push(memberId);
        } catch (error) {
          console.error('Could not deactivate member', memberId, 'for the unpaid months', error instanceof Error ? error.message : error);
        }
      }
      return { deactivated };
    },
    /** A deactivation made by mistake: the member owes again exactly what they owed. */
    undoWaiver: (memberId: string): Promise<void> => repository.undoWaiver(memberId),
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
