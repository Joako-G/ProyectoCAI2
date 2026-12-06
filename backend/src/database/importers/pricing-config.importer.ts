import { readFile } from 'node:fs/promises';
import type { StoreImporter } from '../importer.js';
import { assertPricingConfig } from '../../modules/payments/pricing-config.shape.js';

/**
 * Imports `pricing-config.json`. A missing file has nothing to import: the club keeps the defaults an absent row means.
 * The file is checked like the JSON repository checked it (a file without the threshold gets the default), and an
 * existing row is never overwritten, so a second run changes nothing.
 */
export function createPricingConfigImporter(filePath: string): StoreImporter {
  return {
    store: 'pricing-config',
    async run({ client }) {
      let raw: string;
      try {
        raw = await readFile(filePath, 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { read: 0, inserted: 0, skipped: 0 };
        throw error;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch (error) {
        throw new Error(`Invalid JSON in ${filePath}: ${(error as Error).message}`);
      }
      const config = assertPricingConfig(parsed, `file ${filePath}`);
      const result = await client.query(
        `INSERT INTO pricing_config (tariffs, surcharge_tiers, proration_rule, deregistration_threshold)
         VALUES ($1::jsonb, $2::jsonb, $3::jsonb, $4)
         ON CONFLICT DO NOTHING`,
        [JSON.stringify(config.tariffs), JSON.stringify(config.surchargeTiers), JSON.stringify(config.prorationRule), config.deregistrationThreshold],
      );
      const inserted = result.rowCount ?? 0;
      return { read: 1, inserted, skipped: 1 - inserted };
    },
  };
}
