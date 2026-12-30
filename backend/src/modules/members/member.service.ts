import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { toIsoDate } from '../../shared/date.js';
import { changedFields } from '../audit/audit.fields.js';
import type { AuditRecorder } from '../audit/audit.service.js';
import { SYSTEM_ACTOR_ID } from '../audit/audit.types.js';
import type { CategoryLookup } from './category-lookup.js';
import type { DisciplineHistory } from './discipline-history.js';
import type { DisciplineLookup } from './discipline-lookup.js';
import { ageOn } from './member.age-category.js';
import type { MemberLifecycle } from './member-lifecycle.js';
import type { MemberRepository } from './member.repository.js';
import { buildConsent, validateConsentInput } from './member.consent.js';
import type { Deactivation, Member, MemberCreateInput, MemberInput, MemberListQuery, MemberUpdateInput } from './member.types.js';
import { assertCategoriesAssignable, assertDisciplinesAssignable, validateMemberInput, validateRegistration } from './member.validation.js';

export interface MemberServiceDeps {
  repository: MemberRepository;
  disciplineLookup: DisciplineLookup;
  // The categories of each discipline (migrations 209 and 217). Required, not optional: a missing lookup would silently
  // accept any category name, which is the one mistake this table exists to prevent.
  categoryLookup: CategoryLookup;
  // Optional: when absent, discipline changes are simply not recorded anywhere else.
  disciplineHistory?: DisciplineHistory;
  // Optional: other modules that keep data about a member (face profiles) learn of a deactivation through this port.
  lifecycle?: MemberLifecycle;
  audit: AuditRecorder;
  now?: () => Date;
}

const DNI_QUERY = /^[\d.\s-]+$/;
const BARE_DIGITS_QUERY = /^\d+$/;
const MIN_DNI_DIGITS_WITHOUT_SEPARATORS = 5;

function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

// A bare digit query of any length matches a member number by value (exact, leading zeros ignored:
// "7" = "0007", "10000" = "10000"), so numbers past 9999 stay searchable. It additionally searches DNIs only
// from 5 digits on, or when separated ("30.1"), so a short number never matches every DNI containing it.
function matchesNumber(member: Member, query: string): boolean {
  return BARE_DIGITS_QUERY.test(query) && Number(query) === Number(member.memberNumber);
}

function matchesDni(member: Member, query: string): boolean {
  if (!DNI_QUERY.test(query)) return false;
  const digits = query.replace(/\D/g, '');
  const bare = BARE_DIGITS_QUERY.test(query);
  if (digits === '' || (bare && digits.length < MIN_DNI_DIGITS_WITHOUT_SEPARATORS)) return false;
  return member.dni.includes(digits);
}

function matchesSearch(member: Member, search: string): boolean {
  const query = fold(search.trim());
  if (!query) return true;
  const first = fold(member.firstName);
  const last = fold(member.lastName);
  return (
    `${first} ${last}`.includes(query) ||
    `${last} ${first}`.includes(query) ||
    matchesNumber(member, query) ||
    matchesDni(member, query)
  );
}

function compareByName(a: Member, b: Member): number {
  return (
    fold(a.lastName).localeCompare(fold(b.lastName)) || fold(a.firstName).localeCompare(fold(b.firstName))
  );
}

function nextMemberNumber(members: Member[]): string {
  const highest = members.reduce((max, member) => {
    const number = Number(member.memberNumber);
    return Number.isInteger(number) && number >= 0 ? Math.max(max, number) : max;
  }, 0);
  return String(highest + 1).padStart(4, '0');
}

function findIndex(members: Member[], id: string): number {
  const index = members.findIndex((member) => member.id === id);
  if (index === -1) throw new NotFoundError('Member not found');
  return index;
}

function assertDniAvailable(members: Member[], dni: string, ownId?: string): void {
  if (members.some((member) => member.dni === dni && member.id !== ownId)) {
    throw new ConflictError('A member with this DNI already exists');
  }
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  return left.size === new Set(b).size && b.every((id) => left.has(id));
}

// System-set fields: they change with every save and say nothing about what the person edited.
const AUDIT_IGNORED_MEMBER_FIELDS = ['updatedAt', 'disciplinesChangedOn'];

function replaceAt(members: Member[], index: number, member: Member): Member[] {
  return members.map((current, i) => (i === index ? member : current));
}

export function createMemberService({
  repository,
  disciplineLookup,
  categoryLookup,
  disciplineHistory,
  lifecycle,
  audit,
  now = () => new Date(),
}: MemberServiceDeps) {
  const timestamp = () => now().toISOString();
  const today = () => toIsoDate(now());
  // Undefined when the birth date is unknown (migration 207): the age rules are then skipped, categories included.
  const ageOf = (input: MemberInput) => (input.birthDate ? ageOn(input.birthDate, today()) : undefined);

  // History syncs run one at a time per member and always read the member's CURRENT record, so
  // concurrent saves cannot leave the history behind a newer edit. The two JSON files cannot be written
  // together, so a failure is logged, not raised: the member is saved and the startup reconcile repairs
  // the history using disciplinesChangedOn.
  const syncChains = new Map<string, Promise<void>>();

  function recordDisciplines(memberId: string): Promise<void> {
    if (!disciplineHistory) return Promise.resolve();
    const run = (syncChains.get(memberId) ?? Promise.resolve()).then(async () => {
      try {
        const member = (await repository.list()).find((current) => current.id === memberId);
        if (!member) return;
        await disciplineHistory.onDisciplinesChanged(
          member.id,
          member.disciplineIds,
          member.disciplinesChangedOn ?? today(),
        );
      } catch (error) {
        console.error('Could not record the discipline history of member', memberId, error);
      }
    });
    syncChains.set(memberId, run);
    void run.then(() => {
      if (syncChains.get(memberId) === run) syncChains.delete(memberId);
    });
    return run;
  }

  async function setInactive(id: string, deactivation: Deactivation, actorId: string): Promise<Member> {
    const deactivated = await repository.mutate((members) => {
      const index = findIndex(members, id);
      const current = members[index]!;
      if (current.status === 'inactive') throw new ConflictError('Member is already inactive');
      const member: Member = { ...current, status: 'inactive', deactivation, updatedAt: timestamp() };
      return { members: replaceAt(members, index, member), result: member };
    });
    // The reason is free text and stays out of the log.
    await audit.record({ actorId, action: 'deactivate', entityType: 'member', entityId: deactivated.id });
    // The member is already saved, so a failing listener is logged, not raised.
    try {
      await lifecycle?.onMemberDeactivated(deactivated.id, actorId);
    } catch (error) {
      console.error('Could not tell the other modules that member', deactivated.id, 'was deactivated', error instanceof Error ? error.message : error);
    }
    return deactivated;
  }

  return {
    // A new member needs its consent (RNF-09). Only the seed and the importer may register without one.
    async create(raw: MemberCreateInput, actorId: string, { consentOptional = false } = {}): Promise<Member> {
      const { input, consent } = validateRegistration(raw, today(), consentOptional, await categoryLookup.list());
      assertDisciplinesAssignable(input.disciplineIds, await disciplineLookup.findByIds(input.disciplineIds));
      const created = await repository.mutate((members) => {
        assertDniAvailable(members, input.dni);
        const at = timestamp();
        const member: Member = {
          ...input,
          id: randomUUID(),
          memberNumber: nextMemberNumber(members),
          status: 'active',
          ...(consent && { consent: buildConsent(consent, actorId, at) }),
          disciplinesChangedOn: today(),
          createdAt: at,
          updatedAt: at,
        };
        return { members: [...members, member], result: member };
      });
      await recordDisciplines(created.id);
      await audit.record({ actorId, action: 'create', entityType: 'member', entityId: created.id });
      return created;
    },

    /**
     * Removes a member a request has just created and failed to collect, for the enrollment compensation ONLY.
     * This is not a delete feature: no route reaches it, and the caller must already have read that the member has
     * no payment. The guard here is identity, so a mistaken call cannot take someone else's member: it removes the
     * row only while it is still exactly the one that was created — same id, and untouched since, which a stored
     * member shows by `updatedAt` still equalling `createdAt`. Anything else is a member with a life of its own.
     * Answers whether it removed, so the caller can say so when it did not; it never throws for a miss.
     */
    async removeNewlyCreated(member: Member, actorId: string): Promise<boolean> {
      const removed = await repository.mutate((members) => {
        const stored = members.find((candidate) => candidate.id === member.id);
        if (!stored || stored.createdAt !== member.createdAt || stored.updatedAt !== stored.createdAt) {
          return { members, result: false };
        }
        return { members: members.filter((candidate) => candidate.id !== member.id), result: true };
      });
      if (removed) await audit.record({ actorId, action: 'delete', entityType: 'member', entityId: member.id });
      return removed;
    },

    // Records the consent of a member that has none (stored before RNF-09). It is never overwritten; withdrawal is out of scope.
    async recordConsent(id: string, raw: unknown, actorId: string): Promise<Member> {
      const given = validateConsentInput(raw, today());
      const recorded = await repository.mutate((members) => {
        const index = findIndex(members, id);
        const current = members[index]!;
        if (current.consent) throw new ConflictError('The member already has a consent');
        const at = timestamp();
        const member: Member = { ...current, consent: buildConsent(given, actorId, at), updatedAt: at };
        return { members: replaceAt(members, index, member), result: member };
      });
      // No personal data: the entry only says that the consent field of the member changed.
      await audit.record({ actorId, action: 'update', entityType: 'member', entityId: recorded.id, changedFields: ['consent'] });
      return recorded;
    },

    async update(id: string, raw: MemberUpdateInput, actorId: string): Promise<Member> {
      const input = validateMemberInput(raw, today());
      const found = await disciplineLookup.findByIds(input.disciplineIds);
      const categories = await categoryLookup.list();
      let before!: Member;
      const updated = await repository.mutate((members) => {
        const index = findIndex(members, id);
        before = members[index]!;
        assertDisciplinesAssignable(input.disciplineIds, found, members[index]!.disciplineIds);
        // The member's own categories stay assignable even once retired, so an edit never forces a recategorisation.
        assertCategoriesAssignable(input.disciplineCategories, categories, ageOf(input), members[index]!.disciplineCategories);
        assertDniAvailable(members, input.dni, id);
        const { email: _email, guardian: _guardian, ...current } = members[index]!;
        const member: Member = {
          ...current,
          ...input,
          ...(!sameSet(current.disciplineIds, input.disciplineIds) && { disciplinesChangedOn: today() }),
          updatedAt: timestamp(),
        };
        return { members: replaceAt(members, index, member), result: member };
      });
      await recordDisciplines(updated.id);
      await audit.record({
        actorId,
        action: 'update',
        entityType: 'member',
        entityId: updated.id,
        changedFields: changedFields({ ...before }, { ...updated }, AUDIT_IGNORED_MEMBER_FIELDS),
      });
      return updated;
    },

    async deactivate(id: string, reason: string, actorId: string): Promise<Member> {
      const trimmed = typeof reason === 'string' ? reason.trim() : '';
      if (!trimmed) throw new ValidationError({ reason: 'Reason is required' });
      return setInactive(id, { date: today(), reason: trimmed }, actorId);
    },

    // The daily check's own deactivation, dated the day the member reached the limit. No route reaches it.
    deactivateBySystem: (id: string, deactivation: Deactivation): Promise<Member> => setInactive(id, deactivation, SYSTEM_ACTOR_ID),

    // `mistake` undoes a deactivation that should not have happened; otherwise the member is coming back to the club.
    async reactivate(id: string, actorId: string, { mistake = false } = {}): Promise<Member> {
      if ((await this.getById(id)).status === 'active') throw new ConflictError('Member is already active');
      await lifecycle?.onMemberReactivating?.(id, actorId, mistake);
      const reactivated = await repository.mutate((members) => {
        const index = findIndex(members, id);
        const { deactivation: _deactivation, ...current } = members[index]!;
        if (current.status === 'active') throw new ConflictError('Member is already active');
        const member: Member = { ...current, status: 'active', updatedAt: timestamp() };
        return { members: replaceAt(members, index, member), result: member };
      });
      await audit.record({ actorId, action: 'reactivate', entityType: 'member', entityId: reactivated.id, ...(mistake ? { changedFields: ['deactivationMistake'] } : {}) });
      try {
        await lifecycle?.onMemberReactivated?.(reactivated.id);
      } catch (error) {
        console.error('Could not tell the other modules that member', reactivated.id, 'was reactivated', error instanceof Error ? error.message : error);
      }
      return reactivated;
    },

    async getById(id: string): Promise<Member> {
      const members = await repository.list();
      return members[findIndex(members, id)]!;
    },

    async list({ search = '', status, disciplineId, consent }: MemberListQuery = {}): Promise<Member[]> {
      const members = await repository.list();
      return members
        .filter(
          (member) =>
            (!status || member.status === status) &&
            (!disciplineId || member.disciplineIds.includes(disciplineId)) &&
            (consent !== 'missing' || !member.consent) &&
            matchesSearch(member, search),
        )
        .sort(compareByName);
    },
  };
}

export type MemberService = ReturnType<typeof createMemberService>;
