import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/database/importer.js';
import { createPricingConfigImporter } from '../../src/database/importers/pricing-config.importer.js';
import { createPgPricingConfigRepository } from '../../src/modules/payments/pg-pricing-config.repository.js';
import { DEFAULT_PRORATION_RULE, DEFAULT_SURCHARGE_TIERS, DEFAULT_TARIFF } from '../../src/modules/payments/pricing.js';
import { usePostgres } from '../helpers/postgres.js';

describe('pricing config importer', () => {
  const db = usePostgres();
  let dir: string;
  let file: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'pricing-import-'));
    file = join(dir, 'pricing-config.json');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const run = (options?: { dryRun?: boolean }) => runImport(db.pool, [createPricingConfigImporter(file)], options);
  const config = {
    tariffs: [DEFAULT_TARIFF, { ...DEFAULT_TARIFF, effectiveFrom: '2026-12', activityFee: 25_000 }],
    surchargeTiers: DEFAULT_SURCHARGE_TIERS,
    prorationRule: { afterDay: 20, feePercent: 60 },
    classPassRule: { lastDays: 3, disciplinePercent: 40 },
    deregistrationThreshold: 3,
  };

  it('has nothing to import when the file does not exist', async () => {
    expect(await run()).toEqual([{ store: 'pricing-config', read: 0, inserted: 0, skipped: 0 }]);
    expect((await db.pool.query('SELECT 1 FROM pricing_config')).rowCount).toBe(0);
  });

  it('imports the file as the one stored configuration', async () => {
    await writeFile(file, JSON.stringify(config));
    expect(await run()).toEqual([{ store: 'pricing-config', read: 1, inserted: 1, skipped: 0 }]);
    expect(await createPgPricingConfigRepository(db.pool).read()).toEqual(config);
  });

  it('gives a file that predates the threshold the default threshold of 2', async () => {
    const { deregistrationThreshold: _threshold, ...legacy } = config;
    await writeFile(file, JSON.stringify(legacy));
    await run();
    expect((await createPgPricingConfigRepository(db.pool).read()).deregistrationThreshold).toBe(2);
  });

  it('gives a file that predates enrolling by class the default rule', async () => {
    const { classPassRule: _rule, ...legacy } = config;
    await writeFile(file, JSON.stringify(legacy));
    await run();
    expect((await createPgPricingConfigRepository(db.pool).read()).classPassRule).toEqual({ lastDays: 5, disciplinePercent: 50 });
  });

  it('is idempotent: a second run keeps the row it already has', async () => {
    await writeFile(file, JSON.stringify(config));
    await run();
    await writeFile(file, JSON.stringify({ ...config, deregistrationThreshold: 9, prorationRule: DEFAULT_PRORATION_RULE }));
    expect(await run()).toEqual([{ store: 'pricing-config', read: 1, inserted: 0, skipped: 1 }]);
    expect(await createPgPricingConfigRepository(db.pool).read()).toEqual(config);
  });

  it('refuses a file that is not a valid configuration, and writes nothing', async () => {
    await writeFile(file, JSON.stringify({ ...config, tariffs: [] }));
    await expect(run()).rejects.toThrow(/pricing-config.*invalid pricing config/i);
    expect((await db.pool.query('SELECT 1 FROM pricing_config')).rowCount).toBe(0);
  });

  it('a dry run reports the count and writes nothing', async () => {
    await writeFile(file, JSON.stringify(config));
    expect(await run({ dryRun: true })).toEqual([{ store: 'pricing-config', read: 1, inserted: 1, skipped: 0 }]);
    expect((await db.pool.query('SELECT 1 FROM pricing_config')).rowCount).toBe(0);
  });
});
