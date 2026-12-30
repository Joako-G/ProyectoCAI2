import { randomUUID } from 'node:crypto';
import { toIsoDate } from '../../shared/date.js';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { changedFields } from '../audit/audit.fields.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import type { FeeBenefit } from '../payments/fee-benefit.js';
import type { PricingConfig } from '../payments/pricing-config.types.js';
import { resolveTariff } from '../payments/pricing.js';
import type { Period } from '../payments/pricing.types.js';
import type { ScholarshipRepository } from './scholarship.repository.js';
import { toBenefit } from './scholarship.source.js';
import type { Scholarship, ScholarshipGrantInput, ScholarshipRow, ScholarshipType, ScholarshipTypeInput } from './scholarship.types.js';
import { requirePeriod, validateScholarshipGrant, validateScholarshipType } from './scholarship.validation.js';

/** How far ahead a scholarship may start; it only stops a typo in the year. */
const MAX_MONTHS_AHEAD = 12;

export interface ScholarshipMember {
  id: string;
  memberNumber: string;
  firstName: string;
  lastName: string;
  status: 'active' | 'inactive';
}

export interface ScholarshipServiceDeps {
  repository: ScholarshipRepository;
  members: { getById(id: string): Promise<ScholarshipMember>; list(): Promise<ScholarshipMember[]> };
  pricing: { get(): Promise<PricingConfig> };
  audit: AuditRecorder;
  /** Revises a stored deregistration after the member's scholarship changed. Optional: without it nothing is frozen. */
  deregistrations?: { reviewMember(memberId: string): Promise<unknown> };
  now?: () => Date;
}

function addMonths(period: Period, months: number): Period {
  const [year, month] = period.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 7);
}

/** The last month of a grant: what the secretary chose, or the kind's duration counted from the first month. */
function lastMonthOf({ from, through }: ScholarshipGrantInput, type: ScholarshipType): Period | null {
  if (through !== undefined) return through;
  return type.durationMonths === null ? null : addMonths(from, type.durationMonths - 1);
}

type Span = Pick<Scholarship, 'from' | 'through'>;
const overlaps = (a: Span, b: Span) => (b.through === null || a.from <= b.through) && (a.through === null || b.from <= a.through);

/**
 * The kinds of scholarship and the ones granted (odd/tasks/scholarships.md). The decision to grant one is taken
 * outside the system by the secretary, the club and the teacher; this records it.
 */
export function createScholarshipService({ repository, members, pricing, audit, deregistrations, now = () => new Date() }: ScholarshipServiceDeps) {
  const currentPeriod = () => toIsoDate(now()).slice(0, 7);

  async function findType(id: string): Promise<ScholarshipType> {
    const type = (await repository.listTypes()).find((candidate) => candidate.id === id);
    if (!type) throw new NotFoundError('Scholarship type not found');
    return type;
  }

  async function grantableType(typeId: string): Promise<ScholarshipType> {
    const type = await findType(typeId);
    if (type.status !== 'active') throw new ConflictError('That scholarship is no longer granted');
    return type;
  }

  async function setStatus(id: string, status: ScholarshipType['status'], actorId: string): Promise<ScholarshipType> {
    const current = await findType(id);
    if (current.status === status) throw new ConflictError(`Scholarship type is already ${status}`);
    const updated: ScholarshipType = { ...current, status };
    await repository.saveType(updated);
    await audit.record({ actorId, action: status === 'active' ? 'reactivate' : 'deactivate', entityType: 'scholarship_type', entityId: id });
    return updated;
  }

  // Ending and annulling change one stored grant, re-read under the lock so two of them never overwrite each other.
  async function changeGrant(id: string, change: (grant: Scholarship) => Scholarship): Promise<Scholarship> {
    const stored = (await repository.list()).find((candidate) => candidate.id === id);
    if (!stored) throw new NotFoundError('Scholarship not found');
    return repository.change(stored.memberId, (grants) => {
      const grant = grants.find((candidate) => candidate.id === id);
      if (!grant) throw new NotFoundError('Scholarship not found');
      if (grant.annulledAt) throw new ConflictError('Scholarship is already annulled');
      return change(grant);
    });
  }

  return {
    /** Every kind, retired ones included, unless `status` says otherwise. */
    async listTypes(status?: ScholarshipType['status']): Promise<ScholarshipType[]> {
      const types = await repository.listTypes();
      return status ? types.filter((type) => type.status === status) : types;
    },

    async createType(raw: ScholarshipTypeInput, actorId: string): Promise<ScholarshipType> {
      const type: ScholarshipType = { ...validateScholarshipType(raw), id: randomUUID(), status: 'active', createdAt: now().toISOString() };
      await repository.saveType(type);
      await audit.record({ actorId, action: 'create', entityType: 'scholarship_type', entityId: type.id });
      return type;
    },

    /** Changes what later grants copy; the scholarships already granted keep what they were given. */
    async updateType(id: string, raw: ScholarshipTypeInput, actorId: string): Promise<ScholarshipType> {
      const input = validateScholarshipType(raw);
      const before = await findType(id);
      const updated: ScholarshipType = { ...before, ...input };
      await repository.saveType(updated);
      await audit.record({ actorId, action: 'update', entityType: 'scholarship_type', entityId: id, changedFields: changedFields({ ...before }, { ...updated }) });
      return updated;
    },

    deactivateType: (id: string, actorId: string) => setStatus(id, 'inactive', actorId),
    reactivateType: (id: string, actorId: string) => setStatus(id, 'active', actorId),

    /** The scholarships granted, newest first: one member's, or everyone's. */
    async list(memberId?: string): Promise<ScholarshipRow[]> {
      const [grants, all] = await Promise.all([repository.list(), members.list()]);
      const byId = new Map(all.map((member) => [member.id, member]));
      return grants
        .filter((grant) => memberId === undefined || grant.memberId === memberId)
        .reverse()
        .flatMap((grant) => {
          const member = byId.get(grant.memberId);
          return member ? [{ ...grant, memberNumber: member.memberNumber, memberName: `${member.firstName} ${member.lastName}` }] : [];
        });
    },

    /**
     * Records a scholarship. It may start in a past month: what is unpaid of those months stops being owed, and what
     * was paid stays paid.
     */
    async grant(memberId: string, raw: ScholarshipGrantInput, actorId: string): Promise<Scholarship> {
      const input = validateScholarshipGrant(raw);
      if (input.from > addMonths(currentPeriod(), MAX_MONTHS_AHEAD)) {
        throw new ValidationError({ from: `Must start within the next ${MAX_MONTHS_AHEAD} months` });
      }
      const member = await members.getById(memberId);
      if (member.status !== 'active') throw new ConflictError('Inactive members cannot be granted a scholarship');
      const type = await grantableType(input.typeId);
      const granted = await repository.change(member.id, (grants) => {
        const grant: Scholarship = {
          id: randomUUID(),
          memberId: member.id,
          typeId: type.id,
          name: type.name,
          coverage: type.coverage,
          surcharge: type.surcharge,
          from: input.from,
          through: lastMonthOf(input, type),
          ...(input.note ? { note: input.note } : {}),
          grantedBy: actorId,
          grantedAt: now().toISOString(),
        };
        if (grants.some((other) => !other.annulledAt && overlaps(grant, other))) {
          throw new ConflictError('The member already has a scholarship in some of those months');
        }
        return grant;
      });
      // The note is free text and stays out of the log.
      await audit.record({ actorId, action: 'create', entityType: 'member_scholarship', entityId: member.id });
      await deregistrations?.reviewMember(member.id);
      return granted;
    },

    /** Sets an earlier last month. Extending one is granting it again, so each decision keeps its own record. */
    async end(id: string, through: unknown, actorId: string): Promise<Scholarship> {
      const last = requirePeriod(through, 'through');
      const ended = await changeGrant(id, (grant) => {
        if (last < grant.from) throw new ValidationError({ through: 'The last month cannot be before the first' });
        if (grant.through !== null && last >= grant.through) throw new ValidationError({ through: 'Must be before the current last month' });
        return { ...grant, through: last };
      });
      await audit.record({ actorId, action: 'close', entityType: 'member_scholarship', entityId: ended.memberId });
      await deregistrations?.reviewMember(ended.memberId);
      return ended;
    },

    /** For one granted by mistake: it stops counting in every month, as if it had never been granted. */
    async annul(id: string, actorId: string): Promise<Scholarship> {
      const annulled = await changeGrant(id, (grant) => ({ ...grant, annulledBy: actorId, annulledAt: now().toISOString() }));
      await audit.record({ actorId, action: 'annul', entityType: 'member_scholarship', entityId: annulled.memberId });
      await deregistrations?.reviewMember(annulled.memberId);
      return annulled;
    },

    /** What a kind would cover for someone who is not a member yet, so their enrollment can be priced before they exist. */
    async benefitForNewMember(typeId: string): Promise<FeeBenefit> {
      const type = await grantableType(typeId);
      const from = currentPeriod();
      return toBenefit({ ...type, memberId: '', from, through: null }, resolveTariff((await pricing.get()).tariffs, from));
    },

    /** Undoes the grant of a registration that was not collected; the member it belonged to no longer exists. */
    async removeForMember(memberId: string, actorId: string): Promise<void> {
      if (await repository.removeForMember(memberId)) {
        await audit.record({ actorId, action: 'delete', entityType: 'member_scholarship', entityId: memberId });
      }
    },
  };
}

export type ScholarshipService = ReturnType<typeof createScholarshipService>;
