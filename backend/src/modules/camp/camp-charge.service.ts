import { randomUUID } from 'node:crypto';
import { toIsoDate } from '../../shared/date.js';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import { parseAnnulReason } from '../trialclasses/trial-class.validation.js';
import type { CampChargeRepository } from './camp-charge.repository.js';
import type { CampCharge, CampChargeQuery, ChargeCampInput } from './camp-charge.types.js';
import { parseCampCharge, parseCampChargeQuery } from './camp-charge.validation.js';
import type { CampEnrollment } from './camp-enrollment.types.js';
import type { CampSeason } from './camp-season.types.js';

/** What the module reads from the enrollments, the season and the members; their repository and services satisfy these ports. */
export interface CampChargeServiceDeps {
  repository: CampChargeRepository;
  enrollments: { find(id: string): Promise<CampEnrollment | undefined> };
  seasons: { get(): Promise<CampSeason> };
  members: { list(): Promise<ReadonlyArray<{ id: string; status: 'active' | 'inactive' }>> };
  audit: AuditRecorder;
  now?: () => Date;
}

const sameRequest = (stored: CampCharge, input: ChargeCampInput) =>
  stored.enrollmentId === input.enrollmentId && stored.discount === input.discount && stored.method === input.method;

export function createCampChargeService({ repository, enrollments, seasons, members, audit, now = () => new Date() }: CampChargeServiceDeps) {
  /** The member linked to the enrollment, only while it is active. */
  async function activeMemberOf(enrollmentId: string): Promise<string | undefined> {
    const memberId = (await enrollments.find(enrollmentId))?.memberId;
    if (memberId === undefined) return undefined;
    return (await members.list()).find((member) => member.id === memberId && member.status === 'active')?.id;
  }

  // The agreement percentage is rounded to whole pesos with half going up, like the enrollment month's proration.
  function discountOf(input: ChargeCampInput, season: CampSeason, listPrice: number): number {
    if (input.discount === 'member') return season.memberDiscountAmount;
    if (input.discount === 'agreement') return Math.floor((listPrice * season.agreementDiscountPercent + 50) / 100);
    if (input.discount === 'cash') return season.cashDiscountAmount;
    return 0;
  }

  return {
    // Newest first, annulled ones included.
    async list(query: CampChargeQuery | Record<string, unknown> = {}): Promise<CampCharge[]> {
      const { enrollmentId, dni, from, to } = parseCampChargeQuery(query);
      return (await repository.list())
        .filter(
          (row) =>
            (enrollmentId === undefined || row.enrollmentId === enrollmentId) &&
            (dni === undefined || row.dni === dni) &&
            (from === undefined || row.date >= from) &&
            (to === undefined || row.date <= to),
        )
        .sort((a, b) => b.receiptNumber - a.receiptNumber);
    },

    async getById(id: string): Promise<CampCharge> {
      const found = await repository.find(id);
      if (!found) throw new NotFoundError('Camp charge not found');
      return found;
    },

    // The price, the discount amount and the date are decided here from the season and the clock, never taken from the
    // request. The checks and the write are one transaction under the enrollment's lock; the receipt number is taken last.
    async charge(raw: unknown, actorId: string): Promise<CampCharge> {
      const input = parseCampCharge(raw);
      if (typeof actorId !== 'string' || actorId.trim() === '') throw new ValidationError({ actorId: 'Required' });
      const season = await seasons.get();
      // Read before the transaction, so it never waits for a second connection while holding one.
      const activeMemberId = input.discount === 'member' ? await activeMemberOf(input.enrollmentId) : undefined;
      let created = false as boolean;

      const stored = await repository.inTransaction(async (tx) => {
        created = false;
        const enrollment = await tx.lockEnrollment(input.enrollmentId);
        if (!enrollment) throw new NotFoundError('Camp enrollment not found');
        // A repeated request returns what it already created, whatever the tariffs or the member's status are now.
        const previous = await tx.findByRequestId(input.requestId);
        if (previous) {
          if (!sameRequest(previous, input)) throw new ConflictError('Request id was already used for a different camp charge');
          return previous;
        }
        if (await tx.hasLiveCharge(enrollment.id)) throw new ConflictError('This enrollment is already charged');
        // The link is compared again under the lock, in case the DNI was corrected meanwhile.
        if (input.discount === 'member' && (activeMemberId === undefined || enrollment.memberId !== activeMemberId)) {
          throw new ConflictError('The member discount needs an enrollment linked to an active member');
        }
        const listPrice = enrollment.modality === 'fortnight' ? season.fortnightPrice : season.monthPrice;
        const discountAmount = discountOf(input, season, listPrice);
        const amount = listPrice - discountAmount;
        if (amount < 1) throw new ConflictError('The discount leaves nothing to charge');
        const instant = now();
        const charge: CampCharge = {
          id: randomUUID(),
          // Taken last: the counter's row lock is held from here to the commit, so the series stays gap-free.
          receiptNumber: await tx.nextReceiptNumber(),
          requestId: input.requestId,
          enrollmentId: enrollment.id,
          childName: `${enrollment.firstName} ${enrollment.lastName}`,
          dni: enrollment.dni,
          modality: enrollment.modality,
          turno: enrollment.turno,
          startsOn: enrollment.startsOn,
          endsOn: enrollment.endsOn,
          listPrice,
          discount: input.discount,
          discountAmount,
          amount,
          method: input.method,
          date: toIsoDate(instant),
          createdBy: actorId,
          createdAt: instant.toISOString(),
        };
        await tx.insert(charge);
        created = true;
        return charge;
      });

      // A replayed request wrote nothing, so it leaves no entry either. The audit log never holds the child.
      if (created) await audit.record({ actorId, action: 'create', entityType: 'camp_charge', entityId: stored.id });
      return stored;
    },

    // Who may annul is enforced by the route; this records the reason, the user and the instant.
    async annul(id: string, reason: unknown, actorId: string): Promise<CampCharge> {
      const text = parseAnnulReason(reason);
      if (typeof actorId !== 'string' || actorId.trim() === '') throw new ValidationError({ actorId: 'Required' });
      const annulled = await repository.inTransaction(async (tx) => {
        const current = await tx.lockForAnnulment(id);
        if (!current) throw new NotFoundError('Camp charge not found');
        if (current.annulment) throw new ConflictError('Camp charge is already annulled');
        return tx.annul(id, { reason: text, by: actorId, at: now().toISOString() });
      });
      // The reason is free text and stays out of the log.
      await audit.record({ actorId, action: 'annul', entityType: 'camp_charge', entityId: annulled.id });
      return annulled;
    },
  };
}

export type CampChargeService = ReturnType<typeof createCampChargeService>;
