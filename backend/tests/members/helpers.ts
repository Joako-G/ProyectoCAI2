import { createPgMemberRepository } from '../../src/modules/members/pg-member.repository.js';
import { createMemberService } from '../../src/modules/members/member.service.js';
import type { CategoryLookup, CategoryRef } from '../../src/modules/members/category-lookup.js';
import type { DisciplineLookup, DisciplineRef } from '../../src/modules/members/discipline-lookup.js';
import type { MemberRepository } from '../../src/modules/members/member.repository.js';
import { CURRENT_CONSENT_TEXT_VERSION } from '../../src/modules/members/member.consent.js';
import type { Member, MemberCreateInput } from '../../src/modules/members/member.types.js';
import { resetTables, sharedPool } from '../helpers/postgres.js';
import { noAudit } from '../audit/helpers.js';

export const TODAY = new Date('2026-10-05T15:00:00Z');

export const BASKET = 'disc-basket';
export const VOLLEY = 'disc-volley';
export const RETIRED = 'disc-retired';

export const knownDisciplines: DisciplineRef[] = [
  { id: BASKET, status: 'active' },
  { id: VOLLEY, status: 'active' },
  { id: RETIRED, status: 'inactive' },
];

// Fake of the port the members module depends on; unknown ids are simply absent, like the real lookup.
export function fakeDisciplineLookup(disciplines: DisciplineRef[] = knownDisciplines): DisciplineLookup {
  return { findByIds: async (ids) => disciplines.filter((discipline) => ids.includes(discipline.id)) };
}

/**
 * The four categories the club had hardcoded until migration 209, as rows. They are test data, not a seed: in
 * production `member_categories` ships empty and the secretary loads what the federation sent. Keeping the retired
 * rule here lets every member test go on using the names and ages it always used.
 */
export const retiredClubCategories: Omit<CategoryRef, 'disciplineId'>[] = [
  { name: 'Infantil', status: 'active', minAge: 2, maxAge: 12 },
  { name: 'Cadete', status: 'active', minAge: 13, maxAge: 17 },
  { name: 'Mayor', status: 'active', minAge: 18 },
  { name: 'Vitalicia', status: 'active', minAge: 65 },
];

/** A category the secretary has retired: members keep it, but nobody may be newly given it. */
export const RETIRED_CATEGORY = 'Cadete Retirada';

/** These categories as the ones of a discipline. */
export function inDiscipline(disciplineId: string, categories: readonly CategoryRef[]): CategoryRef[] {
  return categories.map((category) => ({ ...category, disciplineId }));
}

/** Every discipline the tests know has the retired rule, plus a category it retired. */
export const knownCategories: CategoryRef[] = knownDisciplines.flatMap(({ id }) =>
  inDiscipline(id, [...retiredClubCategories, { name: RETIRED_CATEGORY, status: 'inactive', minAge: 13, maxAge: 17 }]),
);

export function fakeCategoryLookup(categories: CategoryRef[] = knownCategories): CategoryLookup {
  return { list: async () => categories };
}

// The consent every new member needs (RNF-09): accepted on screen, with the text version the server expects.
export const virtualConsent = { form: 'virtual', textVersion: CURRENT_CONSENT_TEXT_VERSION, accepted: true } as const;
export const paperConsent = { form: 'paper', givenOn: '2020-01-15' } as const;

/** A registration that says its categories, as the tests that store it as a member need. */
type CategorizedInput = MemberCreateInput & Pick<Member, 'disciplineCategories'>;

export const adultInput: CategorizedInput = {
  consent: virtualConsent,
  firstName: 'Lucía',
  lastName: 'Ríos',
  dni: '30.123.456',
  birthDate: '1990-03-15',
  memberSince: '2015-02-01',
  whatsapp: '1155551234',
  disciplineIds: [BASKET],
  disciplineCategories: { [BASKET]: 'Mayor' },
};

export const minorInput: CategorizedInput = {
  consent: paperConsent,
  firstName: 'Tomás',
  lastName: 'Gómez',
  dni: '50111222',
  birthDate: '2015-06-10',
  memberSince: '2022-03-01',
  whatsapp: '1155551111',
  guardian: { name: 'Ana Gómez', contact: '1155552222' },
  disciplineIds: [VOLLEY],
  disciplineCategories: { [VOLLEY]: 'Infantil' },
};

/** The member fields of a registration, as a stored member has them (the consent is recorded separately). */
export function withoutConsent<T extends { consent?: unknown }>(input: T): Omit<T, 'consent'> {
  const { consent: _consent, ...member } = input;
  return member;
}

/** An empty members table in this test file's PostgreSQL schema, as a new temporary file used to be. */
export async function createMemberRepository(): Promise<MemberRepository> {
  const pool = await sharedPool();
  await resetTables(pool, 'members');
  return createPgMemberRepository(pool);
}

/** Puts exactly these members in the repository, whatever it held (the way a test sets up stored data). */
export async function storeMembers(repository: MemberRepository, members: Member[]): Promise<void> {
  await repository.mutate(() => ({ members, result: undefined }));
}

export async function createTestContext(
  now: () => Date = () => TODAY,
  disciplineLookup: DisciplineLookup = fakeDisciplineLookup(),
  categoryLookup: CategoryLookup = fakeCategoryLookup(),
) {
  const repository = await createMemberRepository();
  const service = createMemberService({ audit: noAudit, repository, now, disciplineLookup, categoryLookup });
  return { service, repository, cleanup: async () => undefined };
}

export function trackContexts() {
  const cleanups: Array<() => Promise<void>> = [];
  return {
    async create(now?: () => Date, disciplineLookup?: DisciplineLookup, categoryLookup?: CategoryLookup) {
      const context = await createTestContext(now, disciplineLookup, categoryLookup);
      cleanups.push(context.cleanup);
      return context;
    },
    async cleanup() {
      while (cleanups.length > 0) await cleanups.pop()!();
    },
  };
}
