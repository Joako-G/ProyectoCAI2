import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createJsonActivityPauseRepository } from '../../src/modules/payments/json-activity-pause.repository.js';
import type { ActivityPause } from '../../src/modules/payments/activity-pause.types.js';

const dirs: string[] = [];
afterEach(async () => {
  while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true });
});

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'activity-pauses-'));
  dirs.push(dir);
  const file = join(dir, 'activity-pauses.json');
  return { file, repository: createJsonActivityPauseRepository(file) };
}

const pause = (overrides: Partial<ActivityPause> = {}): ActivityPause => ({
  id: 'pause-1',
  memberId: 'm1',
  disciplineId: 'basket',
  period: '2026-10',
  markedBy: 'user-secretary',
  markedAt: '2026-10-05T15:00:00.000Z',
  ...overrides,
});

describe('JSON activity pause repository', () => {
  it('reads a missing file as no marks', async () => {
    expect(await (await setup()).repository.list()).toEqual([]);
  });

  it('adds a mark and refuses a second one for the same member, discipline and month', async () => {
    const { repository } = await setup();
    expect(await repository.addIfAbsent(pause())).toBe(true);
    expect(await repository.addIfAbsent(pause({ id: 'pause-2' }))).toBe(false);
    expect(await repository.list()).toEqual([pause()]);
  });

  it('keeps marks that differ in member, discipline or month', async () => {
    const { repository } = await setup();
    await repository.addIfAbsent(pause());
    expect(await repository.addIfAbsent(pause({ id: 'b', memberId: 'm2' }))).toBe(true);
    expect(await repository.addIfAbsent(pause({ id: 'c', disciplineId: 'volley' }))).toBe(true);
    expect(await repository.addIfAbsent(pause({ id: 'd', period: '2026-11' }))).toBe(true);
    expect(await repository.list()).toHaveLength(4);
  });

  it('removes exactly the named mark and says whether there was one', async () => {
    const { repository } = await setup();
    await repository.addIfAbsent(pause());
    await repository.addIfAbsent(pause({ id: 'b', period: '2026-11' }));
    expect(await repository.remove('m1', 'basket', '2026-10')).toBe(true);
    expect(await repository.remove('m1', 'basket', '2026-10')).toBe(false);
    expect((await repository.list()).map((entry) => entry.id)).toEqual(['b']);
  });

  it.each([
    ['text that is not JSON', 'not json'],
    ['an object instead of a list', '{"id":"x"}'],
    ['a mark without a member', JSON.stringify([{ ...pause(), memberId: '' }])],
    ['a mark with a malformed month', JSON.stringify([{ ...pause(), period: '2026-13' }])],
    ['a mark without a discipline', JSON.stringify([{ ...pause(), disciplineId: undefined }])],
    ['a mark without who made it', JSON.stringify([{ ...pause(), markedBy: undefined }])],
  ])('refuses %s and never overwrites the file', async (_name, content) => {
    const { file, repository } = await setup();
    await writeFile(file, content);
    await expect(repository.list()).rejects.toThrow();
    await expect(repository.addIfAbsent(pause())).rejects.toThrow();
    await expect(repository.remove('m1', 'basket', '2026-10')).rejects.toThrow();
    expect(await readFile(file, 'utf8')).toBe(content);
  });
});
