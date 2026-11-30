import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createJsonTrialClassRepository } from '../../src/modules/trialclasses/json-trial-class.repository.js';
import type { TrialClass } from '../../src/modules/trialclasses/trial-class.types.js';

const dirs: string[] = [];

async function fileWith(content: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'trial-repo-'));
  dirs.push(dir);
  const path = join(dir, 'trial-classes.json');
  await writeFile(path, content);
  return path;
}

afterEach(async () => {
  while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true });
});

const record: TrialClass = {
  id: 't1', receiptNumber: 1, requestId: 'request-0001', dni: '30123456', firstName: 'Nora', lastName: 'Díaz', disciplineId: 'basket', disciplineName: 'Básquet',
  teacherId: 'teacher-1', teacherName: 'Marcos', amount: 3000, method: 'cash', date: '2026-10-05', createdBy: 'u1', createdAt: '2026-10-05T15:00:00.000Z',
};

describe('json trial class repository', () => {
  it('reads a missing file as no trial classes and mutates it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'trial-repo-'));
    dirs.push(dir);
    const repository = createJsonTrialClassRepository(join(dir, 'trial-classes.json'));

    expect(await repository.list()).toEqual([]);
    expect(await repository.mutate((current) => ({ trialClasses: [...current, record], result: 'ok' }))).toBe('ok');
    expect(await repository.list()).toEqual([record]);
  });

  it('reads a null teacher id and an annulment', async () => {
    const annulled = { ...record, teacherId: null, annulment: { reason: 'x', by: 'u2', at: '2026-10-06T10:00:00.000Z' } };
    expect(await createJsonTrialClassRepository(await fileWith(JSON.stringify([annulled]))).list()).toEqual([annulled]);
  });

  it('writes nothing when the change throws', async () => {
    const path = await fileWith(JSON.stringify([record]));
    const before = await readFile(path, 'utf8');
    await expect(createJsonTrialClassRepository(path).mutate(() => { throw new Error('refused'); })).rejects.toThrow('refused');
    expect(await readFile(path, 'utf8')).toBe(before);
  });

  it.each([
    ['not an array', '{"id":"t1"}'],
    ['a DNI with dots', JSON.stringify([{ ...record, dni: '30.123.456' }])],
    ['a row without a request id', JSON.stringify([{ ...record, requestId: undefined }])],
    ['a receipt number of zero', JSON.stringify([{ ...record, receiptNumber: 0 }])],
    ['a fractional amount', JSON.stringify([{ ...record, amount: 10.5 }])],
    ['an unknown method', JSON.stringify([{ ...record, method: 'bitcoin' }])],
    ['a date that is not a calendar day', JSON.stringify([{ ...record, date: '2026-02-30' }])],
    ['a teacher id that is not text or null', JSON.stringify([{ ...record, teacherId: 7 }])],
    ['a half-written annulment', JSON.stringify([{ ...record, annulment: { reason: 'x' } }])],
  ])('refuses to read %s', async (_name, content) => {
    await expect(createJsonTrialClassRepository(await fileWith(content)).list()).rejects.toThrow(/Invalid trial classes file/);
  });

  it('refuses to mutate a malformed file and leaves it byte for byte as it was', async () => {
    const content = JSON.stringify([{ ...record, amount: -5 }]);
    const path = await fileWith(content);

    await expect(createJsonTrialClassRepository(path).mutate((current) => ({ trialClasses: [...current, record], result: 1 }))).rejects.toThrow(/Invalid trial classes file/);
    expect(await readFile(path, 'utf8')).toBe(content);
  });
});
