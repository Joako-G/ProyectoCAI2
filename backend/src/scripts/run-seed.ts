import {
  assertCanSeedDisciplines,
  buildSeededDisciplines,
  seedDisciplines,
  type DisciplineSeedEntry,
} from '../modules/disciplines/discipline.seed.js';
import type { DisciplineRepository } from '../modules/disciplines/discipline.repository.js';
import type { MemberRepository } from '../modules/members/member.repository.js';
import {
  assertCanSeedMembers,
  buildSeededMembers,
  seedMembers,
  type SeedEntry,
} from '../modules/members/member.seed.js';

export interface RunSeedOptions {
  disciplineRepository: DisciplineRepository;
  memberRepository: MemberRepository;
  disciplineEntries: DisciplineSeedEntry[];
  memberEntries: SeedEntry[];
  force?: boolean;
}

// Validates everything and checks both refusals before the first write, so a refused or invalid run
// never leaves one store seeded and the other untouched.
export async function runSeed({
  disciplineRepository,
  memberRepository,
  disciplineEntries,
  memberEntries,
  force = false,
}: RunSeedOptions): Promise<{ disciplines: number; members: number }> {
  const catalog = await buildSeededDisciplines(disciplineEntries);
  const disciplineLookup = {
    findByIds: async (ids: readonly string[]) => catalog.filter((discipline) => ids.includes(discipline.id)),
  };
  await buildSeededMembers(memberEntries, disciplineLookup);
  assertCanSeedDisciplines(await disciplineRepository.list(), force);
  assertCanSeedMembers(await memberRepository.list(), force);

  const disciplines = await seedDisciplines({ repository: disciplineRepository, entries: disciplineEntries, force });
  const members = await seedMembers({ repository: memberRepository, disciplineLookup, entries: memberEntries, force });
  return { disciplines, members };
}
