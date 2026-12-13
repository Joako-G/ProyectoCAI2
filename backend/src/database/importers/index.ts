import { activityPausesFilePath, auditFilePath, cashCountsFilePath, deregistrationsFilePath, disciplinesFilePath, expensesFilePath, membersFilePath, membershipsFilePath, paymentsFilePath, pricingConfigFilePath, rentalsFilePath, standingsFilePath, trialClassesFilePath, usersFilePath } from '../../config/paths.js';
import type { StoreImporter } from '../importer.js';
import { createActivityPausesImporter } from './activity-pauses.importer.js';
import { createAuditImporter } from './audit.importer.js';
import { createCashCountsImporter } from './cashcounts.importer.js';
import { createDeregistrationsImporter } from './deregistrations.importer.js';
import { createDisciplinesImporter } from './disciplines.importer.js';
import { createExpensesImporter } from './expenses.importer.js';
import { createMembersImporter } from './members.importer.js';
import { createMembershipsImporter } from './memberships.importer.js';
import { createPaymentsImporter } from './payments.importer.js';
import { createPricingConfigImporter } from './pricing-config.importer.js';
import { createRentalsImporter } from './rentals.importer.js';
import { createStandingsImporter } from './standings.importer.js';
import { createTrialClassesImporter } from './trial-classes.importer.js';
import { createUsersImporter } from './users.importer.js';

/**
 * The importers `pnpm import-json` runs, in order (members, memberships and disciplines first once they exist, then
 * Manu's stores). Each migrated store adds one file here and one line below; payments, trial classes and rentals
 * also raise the receipt counter with `receiptCounter.ensureAtLeast`.
 */
export const storeImporters: readonly StoreImporter[] = [
  createDisciplinesImporter(disciplinesFilePath()),
  createMembersImporter(membersFilePath()),
  createMembershipsImporter(membershipsFilePath()),
  createExpensesImporter(expensesFilePath()),
  createPricingConfigImporter(pricingConfigFilePath()),
  createDeregistrationsImporter(deregistrationsFilePath()),
  createActivityPausesImporter(activityPausesFilePath()),
  // The three receipt stores each raise the shared receipt counter over their own file, so it ends at the highest of the three.
  createPaymentsImporter({ payments: paymentsFilePath() }),
  createTrialClassesImporter(trialClassesFilePath()),
  createRentalsImporter(rentalsFilePath()),
  // The standings carry the history of changes, which cannot be regenerated; the cash counts are append-only closes.
  createStandingsImporter(standingsFilePath()),
  createCashCountsImporter(cashCountsFilePath()),
  // The audit log names records of every other store, but by id only (no foreign keys), so it can go last.
  createAuditImporter(auditFilePath()),
  // The accounts name disciplines by id only (no foreign keys), so they can go last.
  createUsersImporter(usersFilePath()),
];
