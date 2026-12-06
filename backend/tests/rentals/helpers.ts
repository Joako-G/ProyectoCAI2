import type { AuditRecorder } from '../../src/modules/audit/audit.service.js';
import { createPgRentalRepository } from '../../src/modules/rentals/pg-rental.repository.js';
import { createRentalService } from '../../src/modules/rentals/rental.service.js';
import { createPgTrialClassRepository } from '../../src/modules/trialclasses/pg-trial-class.repository.js';
import { createTrialClassService } from '../../src/modules/trialclasses/trial-class.service.js';
import { noAudit } from '../audit/helpers.js';
import { createTestContext as createPayments } from '../payments/payment.helpers.js';
import { basket } from '../trialclasses/helpers.js';

/** 2026-10-05 in the club time zone. */
export const TODAY = new Date('2026-10-05T15:00:00Z');
export const ACTOR = 'user-secretary';
export const HEAD = 'user-head';

/**
 * The real rental service over PostgreSQL (the schema of the payments test context, so all three take receipt numbers from
 * the same counter, as server.ts wires them) and a fixed clock. A space, a tenant and an agreement of 50.000 are already there.
 */
export async function createTestContext(options: { audit?: AuditRecorder; now?: () => Date } = {}) {
  const now = options.now ?? (() => TODAY);
  // Rentals, trial classes and payments take their numbers from the one shared counter.
  const payments = await createPayments({ now });
  const repository = createPgRentalRepository(payments.pool);
  const trialClasses = createTrialClassService({
    repository: createPgTrialClassRepository(payments.pool),
    disciplines: { getById: async () => ({ ...basket }) },
    audit: noAudit,
    now,
  });
  const audit = options.audit ?? noAudit;
  const service = createRentalService({ repository, audit, now });

  /** A catalog with one space, one tenant and an agreement between them. */
  async function seed() {
    const space = await service.catalog.createSpace({ name: 'Salón' }, HEAD);
    const tenant = await service.catalog.createTenant({ name: 'Buffet Sol', taxId: '20-12345678-9' }, HEAD);
    const agreement = await service.catalog.createAgreement({ tenantId: tenant.id, spaceId: space.id, monthlyAmount: 50000 }, HEAD);
    return { space, tenant, agreement };
  }

  return {
    service,
    repository,
    payments,
    trialClasses,
    seed,
    cleanup: async () => {
      await payments.cleanup();
    },
  };
}

export function chargeBody(ids: { tenantId: string; spaceId: string }, extra: Record<string, unknown> = {}) {
  return { ...ids, period: '2026-10', method: 'cash', requestId: 'request-0001', ...extra };
}

export function trackContexts() {
  const cleanups: Array<() => Promise<void>> = [];
  return {
    async create(options?: Parameters<typeof createTestContext>[0]) {
      const context = await createTestContext(options);
      cleanups.push(context.cleanup);
      return context;
    },
    async cleanup() {
      while (cleanups.length > 0) await cleanups.pop()!();
    },
  };
}
