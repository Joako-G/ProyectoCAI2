import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createReceiptSeries, highestReceiptNumberOf } from '../../src/shared/receipt-series.js';
import type { AuditRecorder } from '../../src/modules/audit/audit.service.js';
import { createJsonRentalRepository } from '../../src/modules/rentals/json-rental.repository.js';
import { createRentalService } from '../../src/modules/rentals/rental.service.js';
import { createJsonTrialClassRepository } from '../../src/modules/trialclasses/json-trial-class.repository.js';
import { createTrialClassService } from '../../src/modules/trialclasses/trial-class.service.js';
import { noAudit } from '../audit/helpers.js';
import { createTestContext as createPayments } from '../payments/payment.helpers.js';
import { basket } from '../trialclasses/helpers.js';

/** 2026-10-05 in the club time zone. */
export const TODAY = new Date('2026-10-05T15:00:00Z');
export const ACTOR = 'user-secretary';
export const HEAD = 'user-head';

/**
 * The real rental service over temporary files and a fixed clock, sharing one receipt series with a real payment service
 * and a real trial class service, as server.ts wires them. A space, a tenant and an agreement of 50.000 are already there.
 */
export async function createTestContext(options: { audit?: AuditRecorder; now?: () => Date } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'rentals-'));
  const file = join(dir, 'rentals.json');
  const repository = createJsonRentalRepository(file);
  const now = options.now ?? (() => TODAY);
  const trialRepository = createJsonTrialClassRepository(join(dir, 'trial-classes.json'));
  let payments!: Awaited<ReturnType<typeof createPayments>>;
  const receiptSeries = createReceiptSeries([
    highestReceiptNumberOf(() => payments.repository.list()),
    highestReceiptNumberOf(() => trialRepository.list()),
    highestReceiptNumberOf(async () => (await repository.read()).charges),
  ]);
  payments = await createPayments({ now, receiptSeries });
  const trialClasses = createTrialClassService({
    repository: trialRepository,
    disciplines: { getById: async () => ({ ...basket }) },
    audit: noAudit,
    receiptSeries,
    now,
  });
  const audit = options.audit ?? noAudit;
  const service = createRentalService({ repository, audit, receiptSeries, now });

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
    receiptSeries,
    file,
    seed,
    cleanup: async () => {
      await payments.cleanup();
      await rm(dir, { recursive: true, force: true });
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
