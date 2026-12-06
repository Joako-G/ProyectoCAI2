import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDeregistrationService } from '../../src/modules/payments/deregistration.service.js';
import { createJsonActivityPauseRepository } from '../../src/modules/payments/json-activity-pause.repository.js';
import { createJsonDeregistrationRepository } from '../../src/modules/payments/json-deregistration.repository.js';
import { createJsonPaymentRepository } from '../../src/modules/payments/json-payment.repository.js';
import { createPgPricingConfigRepository } from '../../src/modules/payments/pg-pricing-config.repository.js';
import { createPaymentService } from '../../src/modules/payments/payment.service.js';
import type { AuditRecorder } from '../../src/modules/audit/audit.service.js';
import { createPricingConfigService } from '../../src/modules/payments/pricing-config.service.js';
import type { Membership } from '../../src/modules/memberships/membership.types.js';
import { NotFoundError } from '../../src/shared/errors.js';
import type { ReceiptSeries } from '../../src/shared/receipt-series.js';
import { noAudit } from '../audit/helpers.js';
import { usePostgres } from '../helpers/postgres.js';

/** 2026-10-05 in the club time zone: day 5 has no surcharge. */
export const TODAY = new Date('2026-10-05T15:00:00Z');

// The pricing configuration lives in PostgreSQL: importing this module gives the test file its own schema (emptied before each test).
const db = usePostgres();
export const MEMBER_ID = 'member-lucia';
export const ACTOR = 'user-secretary';

export interface FakeMember {
  id: string;
  status: 'active' | 'inactive';
  deactivation?: { date: string };
}

export function membership(disciplineId: string, startDate: string, endDate?: string, memberId = MEMBER_ID): Membership {
  return {
    id: `${memberId}-${disciplineId}-${startDate}`,
    memberId,
    disciplineId,
    startDate,
    status: endDate ? 'ended' : 'active',
    ...(endDate ? { endDate } : {}),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

export async function createTestContext(
  options: { now?: () => Date; members?: FakeMember[]; memberships?: Membership[]; withDeregistrations?: boolean; audit?: AuditRecorder; receiptSeries?: ReceiptSeries } = {},
) {
  const dir = await mkdtemp(join(tmpdir(), 'payments-'));
  const file = join(dir, 'payments.json');
  const members = options.members ?? [{ id: MEMBER_ID, status: 'active' as const }];
  const memberships = options.memberships ?? [membership('basket', '2026-01-01')];
  const now = options.now ?? (() => TODAY);
  const repository = createJsonPaymentRepository(file);
  const pricing = createPricingConfigService({ audit: noAudit, repository: createPgPricingConfigRepository(db.pool), now });
  // Opt-in: without it a member's standing is derived, as before the debt was frozen.
  const deregistrations = options.withDeregistrations
    ? createDeregistrationService({
        repository: createJsonDeregistrationRepository(join(dir, 'deregistrations.json')),
        members: { list: async () => members },
        memberships: { list: async () => memberships },
        payments: repository,
        pricing,
        now,
      })
    : undefined;
  const activityPausesFile = join(dir, 'activity-pauses.json');
  const activityPauses = createJsonActivityPauseRepository(activityPausesFile);
  const service = createPaymentService({
    ...(deregistrations ? { deregistrations } : {}),
    activityPauses,
    audit: options.audit ?? noAudit,
    ...(options.receiptSeries ? { receiptSeries: options.receiptSeries } : {}),
    repository,
    now,
    pricing,
    members: {
      getById: async (id) => {
        const member = members.find((candidate) => candidate.id === id);
        if (!member) throw new NotFoundError('Member not found');
        return member;
      },
    },
    memberships: { list: async ({ memberId }) => memberships.filter((entry) => entry.memberId === memberId) },
  });
  return { service, repository, deregistrations, activityPauses, activityPausesFile, pricing, members, memberships, file, cleanup: () => rm(dir, { recursive: true, force: true }) };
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
