import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Discipline } from '../../src/modules/disciplines/discipline.types.js';
import type { DisciplineRepository } from '../../src/modules/disciplines/discipline.repository.js';
import type { DisciplineSeedEntry } from '../../src/modules/disciplines/discipline.seed.js';
import type { MemberRepository } from '../../src/modules/members/member.repository.js';
import type { SeedEntry } from '../../src/modules/members/member.seed.js';
import type { Member } from '../../src/modules/members/member.types.js';
import { runSeed } from '../../src/scripts/run-seed.js';

let disciplines: Discipline[];
let members: Member[];
let disciplineEntries: DisciplineSeedEntry[];
let memberEntries: SeedEntry[];

async function readSeed<T>(name: string): Promise<T> {
  return JSON.parse(await readFile(join(__dirname, '../../data', name), 'utf8')) as T;
}

// The seed only needs the repository port, so the orchestration is tested over plain arrays.
const disciplineRepository: DisciplineRepository = {
  list: async () => disciplines,
  async mutate(change) {
    const outcome = change(disciplines);
    disciplines = outcome.disciplines;
    return outcome.result;
  },
};
const memberRepository: MemberRepository = {
  list: async () => members,
  async mutate(change) {
    const outcome = change(members);
    members = outcome.members;
    return outcome.result;
  },
};

beforeEach(async () => {
  disciplines = [];
  members = [];
  disciplineEntries = await readSeed('disciplines.seed.json');
  memberEntries = await readSeed('members.seed.json');
});

const options = (force = false) => ({ disciplineRepository, memberRepository, disciplineEntries, memberEntries, force });

describe('runSeed', () => {
  it('seeds disciplines, then members that reference them', async () => {
    const counts = await runSeed(options());

    expect(counts).toEqual({ disciplines: disciplineEntries.length, members: memberEntries.length });
    const disciplineIds = new Set(disciplines.map((d) => d.id));
    for (const member of members) for (const id of member.disciplineIds) expect(disciplineIds.has(id)).toBe(true);
  });

  it('writes nothing when the members already have data', async () => {
    members = [{ id: 'keep' } as Member];

    await expect(runSeed(options())).rejects.toThrow(/Members already have data/);

    expect(disciplines).toEqual([]);
    expect(members).toEqual([{ id: 'keep' }]);
  });

  it('writes nothing when the disciplines already have data', async () => {
    disciplines = [{ id: 'keep', name: 'Judo', teachers: ['T'], leadTeacher: 'T', status: 'active', trialClassLimit: 1 }];

    await expect(runSeed(options())).rejects.toThrow(/Disciplines file already has data/);

    expect(disciplines.map((d) => d.id)).toEqual(['keep']);
    expect(members).toEqual([]);
  });

  it('writes nothing when a member references a discipline that is not in the seed', async () => {
    memberEntries = [{ ...memberEntries[0]!, disciplineIds: ['not-seeded'] }];

    await expect(runSeed(options())).rejects.toThrow(/Validation failed/);

    expect(disciplines).toEqual([]);
    expect(members).toEqual([]);
  });

  it('replaces both stores when forced', async () => {
    await runSeed(options());
    await expect(runSeed(options(true))).resolves.toMatchObject({ members: memberEntries.length });
  });
});
