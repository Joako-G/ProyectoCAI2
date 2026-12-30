import { discardAudit } from '../audit/audit.service.js';
import type { CategoryLookup, CategoryRef } from './category-lookup.js';
import type { DisciplineLookup } from './discipline-lookup.js';
import type { MemberRepository } from './member.repository.js';
import { createMemberService } from './member.service.js';
import type { Member, MemberCreateInput } from './member.types.js';

// Seeding is not an audited operation (the audit log starts empty), so it writes through a discarding recorder.
const SEED_ACTOR = 'seed';

export interface SeedEntry extends MemberCreateInput {
  deactivationReason?: string;
}

export interface SeedOptions {
  repository: MemberRepository;
  // Entries must reference disciplines this lookup knows (the seeded catalog).
  disciplineLookup: DisciplineLookup;
  entries: SeedEntry[];
  force?: boolean;
  now?: () => Date;
}

function createInMemoryRepository(): MemberRepository {
  let members: Member[] = [];
  return {
    list: async () => members,
    async mutate(change) {
      const outcome = change(members);
      members = outcome.members;
      return outcome.result;
    },
  };
}

/**
 * The categories the demo members in `members.seed.json` were written against, with the ranges the club had before
 * migration 209. They exist ONLY to validate those demo entries: the seed never writes them to `member_categories`,
 * which ships empty so the secretary loads what the federations sent. A demo member therefore holds a name
 * the table does not have, which is the same situation as a category the secretary later retired, and the member
 * stays editable because only a NEW assignment is held to the table.
 */
export const SEED_CATEGORIES: Omit<CategoryRef, 'disciplineId'>[] = [
  { name: 'Infantil', status: 'active', minAge: 2, maxAge: 12 },
  { name: 'Cadete', status: 'active', minAge: 13, maxAge: 17 },
  { name: 'Mayor', status: 'active', minAge: 18 },
  { name: 'Vitalicia', status: 'active', minAge: 65 },
];

/** The demo categories in every discipline the entries name. */
function seedCategoryLookup(entries: readonly SeedEntry[]): CategoryLookup {
  const disciplineIds = new Set(entries.flatMap((entry) => entry.disciplineIds));
  return { list: async () => [...disciplineIds].flatMap((disciplineId) => SEED_CATEGORIES.map((category) => ({ ...category, disciplineId }))) };
}

// Entries go through the service on a scratch repository, so every rule is checked before the target is written once.
export async function buildSeededMembers(
  entries: SeedEntry[],
  disciplineLookup: DisciplineLookup,
  now?: () => Date,
): Promise<Member[]> {
  const scratch = createInMemoryRepository();
  const service = createMemberService({ repository: scratch, disciplineLookup, categoryLookup: seedCategoryLookup(entries), audit: discardAudit, now });
  for (const { deactivationReason, ...input } of entries) {
    // The demo members have no consent unless an entry carries one: they are not assumed to have signed.
    const member = await service.create(input, SEED_ACTOR, { consentOptional: true });
    if (deactivationReason) await service.deactivate(member.id, deactivationReason, SEED_ACTOR);
  }
  return scratch.list();
}

export function assertCanSeedMembers(existing: Member[], force: boolean): void {
  if (existing.length > 0 && !force) {
    throw new Error(`Members already have data (${existing.length} members). Use --force to replace it.`);
  }
}

export async function seedMembers({
  repository,
  disciplineLookup,
  entries,
  force = false,
  now,
}: SeedOptions): Promise<number> {
  const seeded = await buildSeededMembers(entries, disciplineLookup, now);
  await repository.mutate((existing) => {
    assertCanSeedMembers(existing, force);
    return { members: seeded, result: undefined };
  });
  return entries.length;
}
