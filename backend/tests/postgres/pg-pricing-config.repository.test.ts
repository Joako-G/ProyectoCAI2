import { describe, expect, it } from 'vitest';
import { createPgPricingConfigRepository } from '../../src/modules/payments/pg-pricing-config.repository.js';
import type { PricingConfig } from '../../src/modules/payments/pricing-config.types.js';
import { pricingConfigContract } from '../payments/pricing-config.contract.js';
import { usePostgres } from '../helpers/postgres.js';

describe('PostgreSQL pricing config repository', () => {
  const db = usePostgres();

  describe('contract', () => {
    pricingConfigContract({
      repository: () => createPgPricingConfigRepository(db.pool),
      async seed(config: PricingConfig) {
        await db.pool.query(
          `INSERT INTO pricing_config (tariffs, surcharge_tiers, proration_rule, class_pass_rule, deregistration_threshold)
           VALUES ($1::jsonb, $2::jsonb, $3::jsonb, $4::jsonb, $5)`,
          [JSON.stringify(config.tariffs), JSON.stringify(config.surchargeTiers), JSON.stringify(config.prorationRule), JSON.stringify(config.classPassRule), config.deregistrationThreshold],
        );
      },
      async stored() {
        const { rows } = await db.pool.query(
          'SELECT tariffs, surcharge_tiers AS "surchargeTiers", proration_rule AS "prorationRule", class_pass_rule AS "classPassRule", deregistration_threshold AS "deregistrationThreshold" FROM pricing_config',
        );
        return rows[0] as PricingConfig | undefined;
      },
    });
  });

  describe('the table', () => {
    it('holds at most one row', async () => {
      const insert = () =>
        db.pool.query("INSERT INTO pricing_config (tariffs, surcharge_tiers, proration_rule, deregistration_threshold) VALUES ('[]', '[]', '{}', 2)");
      await insert();
      await expect(insert()).rejects.toThrow();
    });

    it('keeps the deregistration threshold a whole number of at least 1', async () => {
      await expect(
        db.pool.query("INSERT INTO pricing_config (tariffs, surcharge_tiers, proration_rule, deregistration_threshold) VALUES ('[]', '[]', '{}', 0)"),
      ).rejects.toThrow();
    });
  });
});
