import { toIsoDate } from '../../shared/date.js';
import { ConflictError, EnrollmentCollectionError } from '../../shared/errors.js';
import type { Member, MemberCreateInput } from '../members/member.types.js';
import type { Payment, RegisterPaymentInput } from '../payments/payment.types.js';
import type { ScholarshipGrantInput } from '../scholarships/scholarship.types.js';

/** The scholarship a new member is taken on with. It always starts the month they enroll. */
export type EnrollmentScholarship = Omit<ScholarshipGrantInput, 'from'>;

/**
 * What registering a new member answers: the member and the enrollment payment that paid for them, which are
 * created as one act.
 */
export interface Enrollment {
  member: Member;
  payment: Payment;
}

export interface EnrollmentServiceDeps {
  members: {
    list(): Promise<Member[]>;
    create(raw: MemberCreateInput, actorId: string): Promise<Member>;
    removeNewlyCreated(member: Member, actorId: string): Promise<boolean>;
  };
  memberships: {
    removeForMember(memberId: string): Promise<void>;
  };
  payments: {
    list(): Promise<Payment[]>;
    register(memberId: string, input: RegisterPaymentInput, actorId: string): Promise<Payment>;
    listForMember(memberId: string): Promise<Payment[]>;
  };
  /** Optional: without it nobody can be taken on with a scholarship. */
  scholarships?: {
    grant(memberId: string, input: ScholarshipGrantInput, actorId: string): Promise<unknown>;
    removeForMember(memberId: string, actorId: string): Promise<void>;
  };
  now?: () => Date;
}

/**
 * Registering a new member and collecting their enrollment are one act: the club's rule is that a secretary may
 * only take on a member who pays the enrollment and the month on the spot. The rest of the system leans on that —
 * the payments module reads "this member has paid something" as "this member was enrolled" — so a member left
 * behind without a payment quietly breaks it, and their enrollment can never be charged again.
 *
 * The two writes belong to different modules, each owning its own transaction, so this orchestrates instead of
 * sharing one: when the collection fails, the member it has just created is removed. A single transaction across
 * both was considered and rejected; the reasoning, and what this leaves uncovered, is in
 * `odd/tasks/atomic-member-enrollment.md`.
 */
export function createEnrollmentService({ members, memberships, payments, scholarships, now = () => new Date() }: EnrollmentServiceDeps) {
  /**
   * Undoes the member of a collection that failed. It never throws and never replaces the failure the caller is
   * about to report: a compensation that cannot run leaves a member the detection read will show, which is worse
   * to hide than to log.
   */
  async function undoMember(member: Member, actorId: string): Promise<void> {
    try {
      // Read before removing, not assumed: a payment stored by a concurrent request makes this a real member.
      const stored = await payments.listForMember(member.id);
      if (stored.length > 0) {
        console.error('Enrollment compensation skipped: member', member.id, 'already has a payment');
        return;
      }
      if (!(await members.removeNewlyCreated(member, actorId))) {
        console.error('Enrollment compensation skipped: member', member.id, 'is no longer the row this request created');
        return;
      }
      // Only after the member is gone: this is the row that made the member reachable, and nothing links back to it.
      await memberships.removeForMember(member.id);
      await scholarships?.removeForMember(member.id, actorId);
    } catch (error) {
      console.error('Enrollment compensation failed for member', member.id, error);
    }
  }

  return {
    /**
     * Creates the member and collects their enrollment. A failure in either leaves nothing behind: a member whose
     * collection fails is removed before the error is reported, so the secretary simply registers them again.
     * A scholarship is granted before collecting, because it decides what is collected, and is undone with the member.
     */
    async registerNewMember(input: MemberCreateInput, payment: RegisterPaymentInput, actorId: string, scholarship?: EnrollmentScholarship): Promise<Enrollment> {
      // Outside the try on purpose: a refusal here created nothing, and it is a data error, not a collection one.
      const member = await members.create(input, actorId);
      try {
        if (scholarship) {
          if (!scholarships) throw new ConflictError('Scholarships are not available');
          await scholarships.grant(member.id, { ...scholarship, from: toIsoDate(now()).slice(0, 7) }, actorId);
        }
        return { member, payment: await payments.register(member.id, payment, actorId) };
      } catch (error) {
        await undoMember(member, actorId);
        throw new EnrollmentCollectionError(error);
      }
    },

    /**
     * The active members who have never been collected: no payment at all, annulled ones aside, since an annulled
     * payment settles nothing. Registering through this service cannot leave one, so a member here was either
     * stored before it existed, imported, written straight into the database, or left by the one failure the
     * compensation does not cover — the process dying between the two writes. Whichever it is, the club should
     * collect them: it is the state in which an enrollment can still quietly be lost.
     */
    async uncollectedMembers(): Promise<Member[]> {
      const [stored, paid] = await Promise.all([members.list(), payments.list()]);
      const collected = new Set(paid.filter((payment) => !payment.annulment).map((payment) => payment.memberId));
      return stored.filter((member) => member.status === 'active' && !collected.has(member.id));
    },
  };
}

export type EnrollmentService = ReturnType<typeof createEnrollmentService>;
