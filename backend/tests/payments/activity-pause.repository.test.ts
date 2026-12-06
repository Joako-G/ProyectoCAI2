import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createJsonActivityPauseRepository } from '../../src/modules/payments/json-activity-pause.repository.js';
import { activityPauseContract, pause } from './activity-pause.contract.js';

describe('JSON activity pause repository', () => {
  let dir: string;
  let file: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'activity-pauses-'));
    file = join(dir, 'activity-pauses.json');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  describe('contract', () => {
    activityPauseContract(() => createJsonActivityPauseRepository(file));
  });

  it.each([
    ['text that is not JSON', 'not json'],
    ['an object instead of a list', '{"id":"x"}'],
    ['a mark without a member', JSON.stringify([{ ...pause(), memberId: '' }])],
    ['a mark with a malformed month', JSON.stringify([{ ...pause(), period: '2026-13' }])],
    ['a mark without a discipline', JSON.stringify([{ ...pause(), disciplineId: undefined }])],
    ['a mark without who made it', JSON.stringify([{ ...pause(), markedBy: undefined }])],
  ])('refuses %s and never overwrites the file', async (_name, content) => {
    await writeFile(file, content);
    const repository = createJsonActivityPauseRepository(file);
    await expect(repository.list()).rejects.toThrow();
    await expect(repository.addIfAbsent(pause())).rejects.toThrow();
    await expect(repository.remove('m1', 'basket', '2026-10')).rejects.toThrow();
    expect(await readFile(file, 'utf8')).toBe(content);
  });
});
