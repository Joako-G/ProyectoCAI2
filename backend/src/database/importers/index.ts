import { activityPausesFilePath, deregistrationsFilePath, pricingConfigFilePath } from '../../config/paths.js';
import type { StoreImporter } from '../importer.js';
import { createActivityPausesImporter } from './activity-pauses.importer.js';
import { createDeregistrationsImporter } from './deregistrations.importer.js';
import { createPricingConfigImporter } from './pricing-config.importer.js';

/**
 * The importers `pnpm import-json` runs, in order (members, memberships and disciplines first once they exist, then
 * Manu's stores). Each migrated store adds one file here and one line below; payments, trial classes and rentals
 * also raise the receipt counter with `receiptCounter.ensureAtLeast`.
 */
export const storeImporters: readonly StoreImporter[] = [
  createPricingConfigImporter(pricingConfigFilePath()),
  createDeregistrationsImporter(deregistrationsFilePath()),
  createActivityPausesImporter(activityPausesFilePath()),
];
