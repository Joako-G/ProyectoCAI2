import { createPgPricingConfigRepository } from '../../src/modules/payments/pg-pricing-config.repository.js';
import type { PricingConfig } from '../../src/modules/payments/pricing-config.types.js';
import { createPricingConfigService } from '../../src/modules/payments/pricing-config.service.js';
import { DEFAULT_TARIFF } from '../../src/modules/payments/pricing.js';
import type { Tariff } from '../../src/modules/payments/pricing.types.js';
import { noAudit } from '../audit/helpers.js';
import { usePostgres } from '../helpers/postgres.js';

/** 2026-10-05 in the club time zone: the current month is 2026-10. */
export const TODAY = new Date('2026-10-05T15:00:00Z');

// Importing this module gives the test file its own PostgreSQL schema (emptied before each test), so the pricing
// service always runs against the real repository.
const db = usePostgres();

export function tariffFrom(effectiveFrom: string, overrides: Partial<Tariff> = {}): Tariff {
  return { ...DEFAULT_TARIFF, effectiveFrom, ...overrides };
}

export async function createTestContext(now: () => Date = () => TODAY) {
  const repository = createPgPricingConfigRepository(db.pool);
  const service = createPricingConfigService({ audit: noAudit, repository, now });
  return {
    service,
    repository,
    /** True once any configuration has been written; the defaults are never stored by reading them. */
    hasStoredConfig: async () => ((await db.pool.query('SELECT 1 FROM pricing_config')).rowCount ?? 0) > 0,
    /** Puts this exact configuration in the table, as if the club had saved it earlier. */
    async seed(config: PricingConfig) {
      await db.pool.query(
        `INSERT INTO pricing_config (tariffs, surcharge_tiers, proration_rule, class_pass_rule, deregistration_threshold)
         VALUES ($1::jsonb, $2::jsonb, $3::jsonb, $4::jsonb, $5)`,
        [JSON.stringify(config.tariffs), JSON.stringify(config.surchargeTiers), JSON.stringify(config.prorationRule), JSON.stringify(config.classPassRule), config.deregistrationThreshold],
      );
    },
    /** Nothing to remove: the schema is emptied before each test. */
    cleanup: async () => undefined,
  };
}
