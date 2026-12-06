import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createJsonPricingConfigRepository } from '../../src/modules/payments/json-pricing-config.repository.js';
import type { PricingConfig } from '../../src/modules/payments/pricing-config.types.js';
import { DEFAULT_PRORATION_RULE, DEFAULT_SURCHARGE_TIERS, DEFAULT_TARIFF } from '../../src/modules/payments/pricing.js';
import { DEFAULT_CONFIG, pricingConfigContract } from './pricing-config.contract.js';

describe('JSON pricing config repository', () => {
  let dir: string;
  let file: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'pricing-config-json-'));
    file = join(dir, 'pricing-config.json');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  describe('contract', () => {
    pricingConfigContract({
      repository: () => createJsonPricingConfigRepository(file),
      seed: (config: PricingConfig) => writeFile(file, JSON.stringify(config)),
      stored: async () => (existsSync(file) ? (JSON.parse(await readFile(file, 'utf8')) as PricingConfig) : undefined),
    });
  });

  describe('a file that is not valid', () => {
    it.each([
      ['invalid JSON', '{not json'],
      ['a JSON array', '[]'],
      ['a missing proration rule', JSON.stringify({ tariffs: [DEFAULT_TARIFF], surchargeTiers: DEFAULT_SURCHARGE_TIERS })],
      ['a threshold of 0', JSON.stringify({ ...DEFAULT_CONFIG, deregistrationThreshold: 0 })],
      ['a non-integer threshold', JSON.stringify({ ...DEFAULT_CONFIG, deregistrationThreshold: 1.5 })],
    ])('is refused with %s and left untouched', async (_label, content) => {
      await writeFile(file, content);
      const repository = createJsonPricingConfigRepository(file);
      await expect(repository.read()).rejects.toThrow();
      await expect(repository.mutate((config) => ({ config, result: undefined }))).rejects.toThrow();
      expect(await readFile(file, 'utf8')).toBe(content);
    });

    it('loads a file that predates the threshold as 2 without rewriting it', async () => {
      const legacy = JSON.stringify({ tariffs: [DEFAULT_TARIFF], surchargeTiers: DEFAULT_SURCHARGE_TIERS, prorationRule: DEFAULT_PRORATION_RULE });
      await writeFile(file, legacy);
      expect((await createJsonPricingConfigRepository(file).read()).deregistrationThreshold).toBe(2);
      expect(await readFile(file, 'utf8')).toBe(legacy);
    });
  });
});
