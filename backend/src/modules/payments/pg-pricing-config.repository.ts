import type pg from 'pg';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import type { PricingConfigRepository } from './pricing-config.repository.js';
import { assertPricingConfig, defaultPricingConfig } from './pricing-config.shape.js';
import type { PricingConfig } from './pricing-config.types.js';

interface PricingConfigRow {
  tariffs: unknown;
  surcharge_tiers: unknown;
  proration_rule: unknown;
  class_pass_rule: unknown;
  deregistration_threshold: number;
}

const COLUMNS = 'tariffs, surcharge_tiers, proration_rule, class_pass_rule, deregistration_threshold';

// A stored row that fails the checks is refused before anyone reads or changes it, like a wrong JSON file was.
function toConfig(row: PricingConfigRow): PricingConfig {
  return assertPricingConfig(
    { tariffs: row.tariffs, surchargeTiers: row.surcharge_tiers, prorationRule: row.proration_rule, classPassRule: row.class_pass_rule, deregistrationThreshold: row.deregistration_threshold },
    'row',
  );
}

async function write(client: Queryable, config: PricingConfig): Promise<void> {
  await client.query(
    `UPDATE pricing_config
        SET tariffs = $1::jsonb, surcharge_tiers = $2::jsonb, proration_rule = $3::jsonb, class_pass_rule = $4::jsonb, deregistration_threshold = $5`,
    [JSON.stringify(config.tariffs), JSON.stringify(config.surchargeTiers), JSON.stringify(config.prorationRule), JSON.stringify(config.classPassRule), config.deregistrationThreshold],
  );
}

/** The configuration lives in PostgreSQL as one row (migration 100); an absent row reads as the club defaults. */
export function createPgPricingConfigRepository(pool: pg.Pool): PricingConfigRepository {
  return {
    async read() {
      const { rows } = await pool.query<PricingConfigRow>(`SELECT ${COLUMNS} FROM pricing_config`);
      return rows[0] ? toConfig(rows[0]) : defaultPricingConfig();
    },
    mutate: (change) =>
      withTransaction(pool, async (client) => {
        // Make sure the row exists so FOR UPDATE has something to lock: two first writers queue on the insert, and the
        // second one then reads what the first wrote. If the change throws, the transaction rolls the row back too.
        const defaults = defaultPricingConfig();
        await client.query(
          `INSERT INTO pricing_config (${COLUMNS}) VALUES ($1::jsonb, $2::jsonb, $3::jsonb, $4::jsonb, $5) ON CONFLICT DO NOTHING`,
          [JSON.stringify(defaults.tariffs), JSON.stringify(defaults.surchargeTiers), JSON.stringify(defaults.prorationRule), JSON.stringify(defaults.classPassRule), defaults.deregistrationThreshold],
        );
        const { rows } = await client.query<PricingConfigRow>(`SELECT ${COLUMNS} FROM pricing_config FOR UPDATE`);
        const outcome = change(toConfig(rows[0]!));
        await write(client, outcome.config);
        return outcome.result;
      }),
  };
}
