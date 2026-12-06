import { randomUUID } from 'node:crypto';
import { toIsoDate } from '../../shared/date.js';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import type { Queryable } from '../../database/transaction.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import type { Membership } from '../memberships/membership.types.js';
import { activeDisciplineIdsForPeriod } from '../memberships/membership.period.js';
import { accountStanding, conceptKey, dueSummary, owedConcepts, settledKeys, type AccountMember } from './account.js';
import type { ActivityPauseRepository } from './activity-pause.repository.js';
import type { ActivityPause } from './activity-pause.types.js';
import { firstPeriodFor, frozenThroughFor } from './deregistration.js';
import type { DeregistrationSource } from './deregistration.repository.js';
import { earliestTariffPeriod, nextPeriod, sameMonthlyFees } from './pricing.js';
import { calculateCharge } from './charge.js';
import type { Charge, ChargeConcept, FirstTimeRegistration } from './charge.types.js';
import type { PaymentRepository } from './payment.repository.js';
import { parseRequestId } from './payment.validation.js';
import {
  PAYMENT_METHODS,
  type AccountStanding,
  type MemberAccount,
  type OwedPeriod,
  type Payment,
  type PreviewOptions,
  type RegisterPaymentInput,
} from './payment.types.js';
import type { PricingConfig } from './pricing-config.types.js';
import type { Period } from './pricing.types.js';

const MAX_REASON_LENGTH = 500;

/** The slice of the members service the payments module needs. */
export interface PaymentMemberLookup {
  getById(id: string): Promise<AccountMember>;
}

export interface PaymentMembershipSource {
  list(query: { memberId: string }): Promise<Membership[]>;
}

export interface PaymentPricingSource {
  get(): Promise<PricingConfig>;
}

export interface PaymentServiceDeps {
  repository: PaymentRepository;
  members: PaymentMemberLookup;
  memberships: PaymentMembershipSource;
  pricing: PaymentPricingSource;
  audit: AuditRecorder;
  /**
   * The stored deregistrations that freeze a debt, the check that records a member who just reached deregistration,
   * and the close that ends a freeze when the member registers again.
   * Optional: without it every standing is derived from the history alone.
   */
  deregistrations?: DeregistrationSource & { evaluateMember(memberId: string): Promise<unknown>; close(memberId: string, closedOn: string, client?: Queryable): Promise<boolean> };
  /**
   * The marks of months without activity. Optional: without it every activity fee of an active discipline is owed,
   * and marking is not available.
   */
  activityPauses?: ActivityPauseRepository;
  now?: () => Date;
}

function requireText(value: unknown, field: string, maxLength: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '') throw new ValidationError({ [field]: 'Required' });
  if (text.length > maxLength) throw new ValidationError({ [field]: `Must be at most ${maxLength} characters` });
  return text;
}

// Copies only the fields each concept kind owns, so a client-sent amount can never reach the charge.
function sanitizeConcepts(concepts: readonly ChargeConcept[]): ChargeConcept[] {
  if (!Array.isArray(concepts)) throw new ValidationError({ concepts: 'Must be a list of concepts' });
  return concepts.map((concept) => {
    switch (concept?.kind) {
      case 'socialFee':
        return { kind: 'socialFee', period: concept.period };
      case 'activityFee':
        return { kind: 'activityFee', period: concept.period, disciplineId: concept.disciplineId };
      case 'enrollment':
      case 'carnetReplacement':
        return { kind: concept.kind };
      default:
        throw new ValidationError({ concepts: 'Unknown concept' });
    }
  });
}

// A non-empty list of distinct, non-blank discipline ids; anything else is a client error.
function sanitizeDisciplineIds(ids: unknown): string[] {
  if (!Array.isArray(ids) || ids.length === 0) throw new ValidationError({ disciplineIds: 'Must be a non-empty list' });
  const cleaned = ids.map((id) => (typeof id === 'string' ? id.trim() : ''));
  if (cleaned.some((id) => id === '')) throw new ValidationError({ disciplineIds: 'Every discipline id must be text' });
  if (new Set(cleaned).size !== cleaned.length) throw new ValidationError({ disciplineIds: 'Repeated discipline' });
  return cleaned;
}

// The concepts a stored payment settled, compared with a new request regardless of order. Surcharge
// lines are derived from activity fees, so they are not concepts the client asked for.
function sameConcepts(payment: Payment, concepts: readonly ChargeConcept[]): boolean {
  const stored = payment.lines.filter((line) => line.kind !== 'activitySurcharge').map(lineKey).sort();
  return JSON.stringify(stored) === JSON.stringify(concepts.map(conceptKey).sort());
}

// Stored activity lines always carry a disciplineId (the repository shape check refuses a file otherwise),
// so the empty fallback only satisfies the optional type and can never cause a false match or a false 409.
function lineKey(line: Payment['lines'][number]): string {
  if (line.kind === 'socialFee') return conceptKey({ kind: 'socialFee', period: line.period });
  if (line.kind === 'activityFee') return conceptKey({ kind: 'activityFee', period: line.period, disciplineId: line.disciplineId ?? '' });
  return line.kind;
}

// The unpaid fees of the month after `asOf`, offered to an up-to-date member only while that month costs the same.
function advanceOffer(
  member: AccountMember,
  history: readonly Membership[],
  payments: readonly Payment[],
  config: PricingConfig,
  asOf: string,
  activityPauses: readonly ActivityPause[],
): OwedPeriod | undefined {
  const period = nextPeriod(asOf.slice(0, 7));
  if (!sameMonthlyFees(config.tariffs, asOf.slice(0, 7), period)) return undefined;
  const owedThrough = owedConcepts({ member, memberships: history, payments, firstPeriod: period, asOf: `${period}-01`, activityPauses });
  return owedThrough.find((entry) => entry.period === period);
}

/** What the member's deregistration records change in their account: the debt frozen at a month, and the first month that can be owed. */
interface DebtScope {
  frozenThrough?: Period;
  firstPeriod: Period;
  /** The marks of months without activity, whose fees are never owed. */
  activityPauses: ActivityPause[];
}

interface DerivedAccount {
  owed: OwedPeriod[];
  standing: AccountStanding;
  /** Deregistered with every old month paid: the member may register again as a first-time member. */
  reregistering: boolean;
}

export function createPaymentService({ repository, members, memberships, pricing, audit, deregistrations, activityPauses, now = () => new Date() }: PaymentServiceDeps) {
  const today = () => toIsoDate(now());

  // The member's records decide how far back and how far forward the debt reaches: an open record freezes it,
  // and a closed one (a re-registration) means the months before that registration are never owed.
  async function debtScopeOf(memberId: string, config: PricingConfig): Promise<DebtScope> {
    const records = deregistrations ? await deregistrations.list() : [];
    const frozenThrough = frozenThroughFor(records, memberId);
    return {
      firstPeriod: firstPeriodFor(records, memberId, earliestTariffPeriod(config)),
      activityPauses: activityPauses ? await activityPauses.list() : [],
      ...(frozenThrough ? { frozenThrough } : {}),
    };
  }

  function chargeFor(
    config: PricingConfig,
    concepts: ChargeConcept[],
    registration: FirstTimeRegistration | undefined,
    allowAdvance = false,
  ): Charge {
    return calculateCharge({
      tariffs: config.tariffs,
      surchargeTiers: config.surchargeTiers,
      prorationRule: config.prorationRule,
      paymentDate: today(),
      concepts,
      allowAdvance,
      ...(registration ? { registration } : {}),
    });
  }

  // The account as of today, derived from the given payments, so register can run it on the list it is about to extend.
  // `registering` is a first-time registration being asked for: a member whose old debt is all paid then owes the
  // current month as a new member would (the months spent deregistered are never owed).
  function standingFor(member: AccountMember, history: readonly Membership[], payments: readonly Payment[], config: PricingConfig, scope: DebtScope, registering = false): DerivedAccount {
    const frozen = scope.frozenThrough !== undefined;
    const old = owedConcepts({ member, memberships: history, payments, firstPeriod: scope.firstPeriod, asOf: today(), activityPauses: scope.activityPauses, ...(scope.frozenThrough ? { frozenThrough: scope.frozenThrough } : {}) });
    const reregistering = frozen && old.length === 0;
    if (registering && reregistering) {
      const month = today().slice(0, 7);
      const owed = owedConcepts({ member, memberships: history, payments, firstPeriod: month > scope.firstPeriod ? month : scope.firstPeriod, asOf: today(), activityPauses: scope.activityPauses });
      return { owed, standing: accountStanding(owed, today(), config), reregistering };
    }
    return { owed: old, standing: accountStanding(old, today(), config, frozen), reregistering };
  }

  // The next month is offered only when nothing is owed: a current month that is not due yet leaves the standing
  // up to date, but it must still be paid before paying ahead.
  function canOfferAdvance(member: AccountMember, owed: readonly OwedPeriod[], standing: AccountStanding): boolean {
    return standing === 'up_to_date' && owed.length === 0 && member.status === 'active';
  }

  // The social and activity fees a client asks for must be ones the member owes today or is offered in advance;
  // anything else (a discipline the member is not in, a month before joining) is never charged.
  function assertOffered(
    concepts: readonly ChargeConcept[],
    member: AccountMember,
    history: readonly Membership[],
    payments: readonly Payment[],
    config: PricingConfig,
    owed: readonly OwedPeriod[],
    standing: AccountStanding,
    pauses: readonly ActivityPause[],
  ): void {
    const advance = canOfferAdvance(member, owed, standing) ? advanceOffer(member, history, payments, config, today(), pauses) : undefined;
    const offered = new Set([...owed, ...(advance ? [advance] : [])].flatMap((entry) => entry.concepts.map(conceptKey)));
    const notOffered = concepts
      .filter((concept) => concept.kind === 'socialFee' || concept.kind === 'activityFee')
      .map(conceptKey)
      .filter((key) => !offered.has(key));
    if (notOffered.length > 0) throw new ValidationError({ concepts: `Not owed: ${notOffered.join(', ')}` });
  }

  // Enrollment belongs to a new member (no payment yet) or to a deregistered one who has paid the whole old debt;
  // anyone else already paid it, and a deregistered member still owing must pay that debt first.
  function enrollmentOpen(payments: readonly Payment[], memberId: string, account: DerivedAccount): boolean {
    const hasPaid = payments.some((payment) => payment.memberId === memberId && !payment.annulment);
    return !hasPaid || account.reregistering;
  }

  function assertEnrollmentOpen(payments: readonly Payment[], memberId: string, account: DerivedAccount): void {
    if (enrollmentOpen(payments, memberId, account)) return;
    if (account.standing === 'deregistered') {
      throw new ConflictError('Pay the previous debt first: a deregistered member must settle the old months before registering again');
    }
    throw new ConflictError('Already paid: enrollment');
  }

  // A first-time registration is charged on the day it is made; a client-sent date is never trusted.
  // The one place the enrollment date is decided, used for pricing and for the stored payment.
  function registrationFor(request: PreviewOptions['registration']): FirstTimeRegistration | undefined {
    return request ? { enrollmentDate: today() } : undefined;
  }

  function requireActivityPauses(): ActivityPauseRepository {
    if (!activityPauses) throw new Error('Months without activity are not available: no activity pauses store was configured');
    return activityPauses;
  }

  async function findPayment(match: (payment: Payment) => boolean): Promise<Payment> {
    const found = (await repository.list()).find(match);
    if (!found) throw new NotFoundError('Payment not found');
    return found;
  }

  return {
    // The charge for the given concepts as of today, without writing anything.
    async preview(memberId: string, concepts: readonly ChargeConcept[], options: PreviewOptions = {}): Promise<Charge> {
      const member = await members.getById(memberId);
      const sanitized = sanitizeConcepts(concepts);
      const registration = registrationFor(options.registration);
      const [config, history, payments] = await Promise.all([pricing.get(), memberships.list({ memberId }), repository.list()]);
      const scope = await debtScopeOf(memberId, config);
      const account = standingFor(member, history, payments, config, scope, registration !== undefined);
      if (registration) assertEnrollmentOpen(payments, memberId, account);
      assertOffered(sanitized, member, history, payments, config, account.owed, account.standing, scope.activityPauses);
      return chargeFor(config, sanitized, registration, account.standing === 'up_to_date');
    },

    // What a brand-new member pays today: enrollment, the month's social fee and one activity fee per chosen
    // discipline, priced as a first-time registration. Nothing exists yet, so nothing is read or written.
    async previewEnrollment(disciplineIds: readonly string[]): Promise<Charge> {
      const ids = sanitizeDisciplineIds(disciplineIds);
      const period = today().slice(0, 7);
      const concepts: ChargeConcept[] = [
        { kind: 'enrollment' },
        { kind: 'socialFee', period },
        ...ids.map((disciplineId) => ({ kind: 'activityFee' as const, period, disciplineId })),
      ];
      return chargeFor(await pricing.get(), concepts, registrationFor({}));
    },

    // Recomputes the charge server-side and writes one payment with the next receipt number, atomically.
    async register(memberId: string, input: RegisterPaymentInput, actorId: string): Promise<Payment> {
      const member = await members.getById(memberId);
      if (!PAYMENT_METHODS.includes(input.method)) {
        throw new ValidationError({ method: `Must be one of ${PAYMENT_METHODS.join(', ')}` });
      }
      const actor = requireText(actorId, 'actorId', 100);
      const concepts = sanitizeConcepts(input.concepts);
      const requestId = input.requestId === undefined ? undefined : parseRequestId(input.requestId);
      if (member.status !== 'active') throw new ConflictError('Inactive members cannot make payments');
      const config = await pricing.get();
      const registration = registrationFor(input.registration);
      const history = await memberships.list({ memberId });
      // A member deregistered by the history but not yet recorded is recorded before this payment can change what they owe.
      await deregistrations?.evaluateMember(memberId);
      const scope = await debtScopeOf(memberId, config);
      let created = false as boolean;
      // The whole registration is one transaction: the member's lock, the checks, the receipt number, the payment and the
      // close of the deregistration record commit together, so a failure anywhere stores nothing and uses no number.
      const registered = await repository.inTransaction(async (tx) => {
        // One registration of this member at a time: the checks below read the member's payments, and two concurrent
        // ones must not both pass them.
        await tx.lockMember(memberId);
        const payments = await tx.listForMember(memberId);
        // Idempotency: a repeated request returns the payment it already created and writes nothing. This
        // runs before the already-paid check, because that payment is what settled the concepts.
        const previous = requestId === undefined ? undefined : await tx.findByRequestId(requestId);
        if (previous) {
          if (previous.memberId !== memberId || !sameConcepts(previous, concepts)) {
            throw new ConflictError('Request id was already used for a different payment');
          }
          // A payment stored before the close joined its transaction may still have an open record: finish the close.
          if (previous.registration !== undefined && standingFor(member, history, payments, config, scope).reregistering) {
            await deregistrations?.close(memberId, previous.paymentDate, tx.client);
          }
          return previous;
        }
        const settled = settledKeys(payments, memberId);
        const alreadyPaid = concepts.map(conceptKey).filter((key) => settled.has(key));
        if (alreadyPaid.length > 0) throw new ConflictError(`Already paid: ${alreadyPaid.join(', ')}`);
        const account = standingFor(member, history, payments, config, scope, registration !== undefined);
        if (registration) assertEnrollmentOpen(payments, memberId, account);
        assertOffered(concepts, member, history, payments, config, account.owed, account.standing, scope.activityPauses);
        const charge = chargeFor(config, concepts, registration, account.standing === 'up_to_date');
        const payment: Payment = {
          id: randomUUID(),
          // Taken last, inside the transaction, from the series shared with trial classes and rentals.
          receiptNumber: await tx.nextReceiptNumber(),
          memberId,
          method: input.method,
          paymentDate: today(),
          lines: charge.lines,
          total: charge.total,
          ...(registration ? { registration } : {}),
          createdBy: actor,
          createdAt: now().toISOString(),
          ...(requestId === undefined ? {} : { requestId }),
        };
        await tx.insert(payment);
        // Ends the member's freeze in the same transaction: the registration and the close stand or fall together.
        if (registration !== undefined && account.reregistering) await deregistrations?.close(memberId, payment.paymentDate, tx.client);
        created = true;
        return payment;
      });
      // A replayed request wrote nothing, so it leaves no entry either.
      if (created) await audit.record({ actorId: actor, action: 'create', entityType: 'payment', entityId: registered.id });
      return registered;
    },

    // Who may annul is enforced by the route; this records the reason, the actor and the date.
    async annul(paymentId: string, reason: string, actorId: string): Promise<Payment> {
      const text = requireText(reason, 'reason', MAX_REASON_LENGTH);
      const actor = requireText(actorId, 'actorId', 100);
      const annulled = await repository.inTransaction(async (tx) => {
        // Locks the payment's member first, as a registration does, then the payment itself.
        const current = await tx.lockForAnnulment(paymentId);
        if (!current) throw new NotFoundError('Payment not found');
        if (current.annulment) throw new ConflictError('Payment is already annulled');
        // The payment that closed a deregistration cannot be undone: the record would stay closed for a member who did not re-register.
        const records = deregistrations ? await deregistrations.list(tx.client) : [];
        if (current.registration && records.some((record) => record.memberId === current.memberId && record.closedOn === current.paymentDate)) {
          throw new ConflictError('A re-registration payment cannot be annulled');
        }
        return tx.annul(paymentId, { reason: text, annulledBy: actor, annulledAt: now().toISOString() });
      });
      // The reason is free text and stays out of the log.
      await audit.record({ actorId: actor, action: 'annul', entityType: 'payment', entityId: annulled.id });
      return annulled;
    },

    // A number looks up by receipt number, a string by payment id.
    getReceipt(ref: number | string): Promise<Payment> {
      return findPayment((payment) => (typeof ref === 'number' ? payment.receiptNumber === ref : payment.id === ref));
    },

    async history(memberId: string): Promise<Payment[]> {
      await members.getById(memberId);
      return (await repository.list())
        .filter((payment) => payment.memberId === memberId)
        .sort((a, b) => a.receiptNumber - b.receiptNumber);
    },

    async account(memberId: string): Promise<MemberAccount> {
      const member = await members.getById(memberId);
      const [history, payments, config] = await Promise.all([
        memberships.list({ memberId }),
        repository.list(),
        pricing.get(),
      ]);
      const asOf = today();
      const scope = await debtScopeOf(memberId, config);
      const { owed, standing, reregistering } = standingFor(member, history, payments, config, scope);
      const advance = canOfferAdvance(member, owed, standing) ? advanceOffer(member, history, payments, config, asOf, scope.activityPauses) : undefined;
      // The fees of the re-registration month, offered with the enrollment once the old debt is paid.
      const reregistration = reregistering ? standingFor(member, history, payments, config, scope, true).owed.find((entry) => entry.period === asOf.slice(0, 7)) : undefined;
      return {
        memberId,
        asOf,
        standing,
        unpaidPeriodCount: owed.length,
        ...dueSummary(owed, asOf, config.surchargeTiers),
        owed,
        enrollmentAvailable: enrollmentOpen(payments, memberId, { owed, standing, reregistering }),
        ...(advance ? { advance } : {}),
        ...(reregistration ? { reregistration } : {}),
        // Only the current month's marks matter to the screen: it marks and undoes that month alone.
        activityPauses: scope.activityPauses
          .filter((pause) => pause.memberId === memberId && pause.period === asOf.slice(0, 7))
          .map(({ disciplineId, period }) => ({ disciplineId, period })),
      };
    },

    // Marks the current month as without activity for one of the member's disciplines: that month then owes the social
    // fee but not that discipline's activity fee. Only the current month of the club time zone can be marked.
    async markActivityPause(memberId: string, disciplineId: string, actorId: string): Promise<ActivityPause> {
      const store = requireActivityPauses();
      const member = await members.getById(memberId);
      const discipline = requireText(disciplineId, 'disciplineId', 100);
      const actor = requireText(actorId, 'actorId', 100);
      const period = today().slice(0, 7);
      if (member.status !== 'active') throw new ConflictError('Inactive members have no activity fee to mark');
      const [config, history, payments] = await Promise.all([pricing.get(), memberships.list({ memberId }), repository.list()]);
      const account = standingFor(member, history, payments, config, await debtScopeOf(memberId, config));
      if (account.standing === 'deregistered') throw new ConflictError('A deregistered member cannot be marked without activity');
      if (!activeDisciplineIdsForPeriod(history, memberId, period).includes(discipline)) {
        throw new ConflictError('The member has no active membership in that discipline this month');
      }
      // Worded apart from the payment's "Already paid: ..." so the screen can explain each case on its own.
      if (settledKeys(payments, memberId).has(conceptKey({ kind: 'activityFee', period, disciplineId: discipline }))) {
        throw new ConflictError('The activity fee of this month is already paid');
      }
      const pause: ActivityPause = { id: randomUUID(), memberId, disciplineId: discipline, period, markedBy: actor, markedAt: now().toISOString() };
      if (!(await store.addIfAbsent(pause))) throw new ConflictError('That discipline is already marked without activity this month');
      await audit.record({ actorId: actor, action: 'create', entityType: 'activity_pause', entityId: memberId });
      return pause;
    },

    // Undoes the current month's mark. A mark of an earlier month is history and cannot be undone.
    async undoActivityPause(memberId: string, disciplineId: string, actorId: string): Promise<void> {
      const store = requireActivityPauses();
      await members.getById(memberId);
      const discipline = requireText(disciplineId, 'disciplineId', 100);
      const actor = requireText(actorId, 'actorId', 100);
      if (!(await store.remove(memberId, discipline, today().slice(0, 7)))) throw new ConflictError('No mark without activity to undo for that discipline this month');
      await audit.record({ actorId: actor, action: 'delete', entityType: 'activity_pause', entityId: memberId });
    },
  };
}

export type PaymentService = ReturnType<typeof createPaymentService>;
