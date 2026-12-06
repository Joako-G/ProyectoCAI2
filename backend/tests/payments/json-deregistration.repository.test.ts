import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createJsonDeregistrationRepository } from '../../src/modules/payments/json-deregistration.repository.js';
import { deregistrationContract, record } from './deregistration.contract.js';

describe('JSON deregistration repository', () => {
  let dir: string;
  let file: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'deregistrations-json-'));
    file = join(dir, 'deregistrations.json');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  describe('contract', () => {
    deregistrationContract(() => createJsonDeregistrationRepository(file));
  });

  it('refuses a malformed file without overwriting it', async () => {
    const repository = createJsonDeregistrationRepository(file);
    await writeFile(file, JSON.stringify({ not: 'an array' }), 'utf8');
    await expect(repository.list()).rejects.toThrow(/Invalid deregistrations file/);
    await expect(repository.openIfAbsent({ ...record(), recordedAt: 'x', closedOn: undefined })).rejects.toThrow();
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ not: 'an array' });
  });
});
