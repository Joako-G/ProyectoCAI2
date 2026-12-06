import { randomUUID } from 'node:crypto';
import { toIsoDate } from '../../shared/date.js';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import type { RentalRepository } from './rental.repository.js';
import type { ChargeRentalInput, RentalCharge, RentalChargeQuery } from './rental.types.js';
import { parseAnnulReason, parseChargeBody, parseListQuery } from './rental.validation.js';

/** A rent can be recorded for a month up to this many months before the current one (a late or catch-up payment)... */
export const MONTHS_BACK = 12;
/** ...and up to this many months after it (a tenant who pays ahead). */
export const MONTHS_AHEAD = 3;

export interface RentalChargeDeps {
  repository: RentalRepository;
  audit: AuditRecorder;
  now?: () => Date;
}

const monthIndex = (period: string) => Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7)) - 1;

// An omitted amount means "the agreement's", so only a given one is compared.
function sameRequest(stored: RentalCharge, input: ChargeRentalInput): boolean {
  return (
    stored.tenantId === input.tenantId &&
    stored.spaceId === input.spaceId &&
    stored.period === input.period &&
    stored.method === input.method &&
    (input.amount === undefined || stored.amount === input.amount) &&
    stored.transferReference === input.transferReference &&
    stored.transferDate === input.transferDate
  );
}

export function createRentalChargeService({ repository, audit, now = () => new Date() }: RentalChargeDeps) {
  return {
    // Newest first, annulled ones included.
    async list(query: RentalChargeQuery = {}): Promise<RentalCharge[]> {
      const { tenantId, spaceId, period } = parseListQuery(query);
      return (await repository.read()).charges
        .filter((charge) => (tenantId === undefined || charge.tenantId === tenantId) && (spaceId === undefined || charge.spaceId === spaceId) && (period === undefined || charge.period === period))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.receiptNumber - a.receiptNumber);
    },

    async getById(id: string): Promise<RentalCharge> {
      const found = (await repository.read()).charges.find((charge) => charge.id === id);
      if (!found) throw new NotFoundError('Rental charge not found');
      return found;
    },

    // The names, the default amount, the date and the receipt number are decided here from the catalog and the clock,
    // never taken from the request. The checks and the write are one transaction under the month's lock, and the
    // receipt number is taken last.
    async charge(raw: unknown, actorId: string): Promise<RentalCharge> {
      const input = parseChargeBody(raw);
      if (typeof actorId !== 'string' || actorId.trim() === '') throw new ValidationError({ actorId: 'Required' });
      let created = false as boolean;

      const stored = await repository.inTransaction(async (tx) => {
        created = false;
        await tx.lockCharge(input.tenantId, input.spaceId, input.period);
        // A repeated request returns what it already created and writes nothing. It runs before every other check,
        // because a replay must still answer after the month was charged again or the space was closed.
        const previous = await tx.findChargeByRequestId(input.requestId);
        if (previous) {
          if (!sameRequest(previous, input)) throw new ConflictError('Request id was already used for a different rental charge');
          return previous;
        }

        // Shared row locks: the tenant and the space cannot be deactivated until this charge is stored.
        const tenant = await tx.get('tenant', input.tenantId, 'share');
        const space = await tx.get('space', input.spaceId, 'share');
        if (!tenant || !space) {
          throw new ValidationError({ ...(tenant ? {} : { tenantId: 'Unknown tenant' }), ...(space ? {} : { spaceId: 'Unknown space' }) });
        }
        if (!tenant.active) throw new ConflictError('The tenant is inactive');
        if (!space.active) throw new ConflictError('The space is inactive');

        const instant = now();
        const today = toIsoDate(instant);
        const current = monthIndex(today.slice(0, 7));
        const rented = monthIndex(input.period);
        if (rented < current - MONTHS_BACK || rented > current + MONTHS_AHEAD) {
          throw new ValidationError({ period: `Must be between ${MONTHS_BACK} months back and ${MONTHS_AHEAD} months ahead of the current month` });
        }
        if (input.transferDate !== undefined && input.transferDate > today) {
          throw new ValidationError({ transferDate: 'The transfer date cannot be in the future' });
        }

        const agreement = await tx.findActiveAgreement(tenant.id, space.id);
        const amount = input.amount ?? agreement?.monthlyAmount;
        if (amount === undefined) throw new ValidationError({ amount: 'Required: the tenant has no active agreement for this space' });

        // One receipt per tenant, space and month; an annulled one frees the month again (rule 5).
        if (await tx.isMonthCharged(tenant.id, space.id, input.period)) {
          throw new ConflictError('This month was already charged for this tenant and space');
        }

        const charge: RentalCharge = {
          id: randomUUID(),
          // Taken last: the counter's row lock is held from here to the commit, so the series stays gap-free.
          receiptNumber: await tx.nextReceiptNumber(),
          requestId: input.requestId,
          tenantId: tenant.id,
          tenantName: tenant.name,
          spaceId: space.id,
          spaceName: space.name,
          agreementId: agreement?.id ?? null,
          period: input.period,
          amount,
          method: input.method,
          ...(input.transferReference ? { transferReference: input.transferReference } : {}),
          ...(input.transferDate ? { transferDate: input.transferDate } : {}),
          date: today,
          createdBy: actorId,
          createdAt: instant.toISOString(),
        };
        await tx.insertCharge(charge);
        created = true;
        return charge;
      });

      // A replayed request wrote nothing, so it leaves no entry either. The audit log never holds the tenant or the amount.
      if (created) await audit.record({ actorId, action: 'create', entityType: 'rental', entityId: stored.id });
      return stored;
    },

    // Who may annul is enforced by the route; this records the reason, the user and the instant.
    async annul(id: string, reason: unknown, actorId: string): Promise<RentalCharge> {
      const text = parseAnnulReason(reason);
      if (typeof actorId !== 'string' || actorId.trim() === '') throw new ValidationError({ actorId: 'Required' });
      const annulled = await repository.inTransaction(async (tx) => {
        const current = await tx.lockChargeForAnnulment(id);
        if (!current) throw new NotFoundError('Rental charge not found');
        if (current.annulment) throw new ConflictError('Rental charge is already annulled');
        return tx.annulCharge(id, { reason: text, by: actorId, at: now().toISOString() });
      });
      // The reason is free text and stays out of the log.
      await audit.record({ actorId, action: 'annul', entityType: 'rental', entityId: annulled.id });
      return annulled;
    },
  };
}

export type RentalChargeService = ReturnType<typeof createRentalChargeService>;
