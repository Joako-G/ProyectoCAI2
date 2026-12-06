import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Membership } from '../../src/modules/memberships/membership.types.js';
import type { ChargeLine } from '../../src/modules/payments/charge.types.js';
import { createDeregistrationService } from '../../src/modules/payments/deregistration.service.js';
import { createPgDeregistrationRepository } from '../../src/modules/payments/pg-deregistration.repository.js';
import type { Payment } from '../../src/modules/payments/payment.types.js';
import type { PricingConfig } from '../../src/modules/payments/pricing-config.types.js';
import { DEFAULT_PRORATION_RULE, DEFAULT_SURCHARGE_TIERS, DEFAULT_TARIFF } from '../../src/modules/payments/pricing.js';
import { createJsonStandingRepository } from '../../src/modules/standings/json-standing.repository.js';
import { createStandingService, type StandingMember } from '../../src/modules/standings/standing.service.js';
import { usePostgres } from '../helpers/postgres.js';

// The deregistration records live in PostgreSQL: importing this module gives the test file its own schema (emptied before each test).
const db = usePostgres();

export function config(deregistrationThreshold = 2): PricingConfig {
  return { tariffs: [DEFAULT_TARIFF], surchargeTiers: [...DEFAULT_SURCHARGE_TIERS], prorationRule: DEFAULT_PRORATION_RULE, deregistrationThreshold };
}

export function basket(memberId: string, startDate: string): Membership {
  return {
    id: `${memberId}-basket`,
    memberId,
    disciplineId: 'basket',
    startDate,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

export function paid(memberId: string, paymentDate: string, periods: string[], annulled = false): Payment {
  const lines: ChargeLine[] = periods.flatMap((period) => [
    { kind: 'socialFee' as const, period, amount: 20000 },
    { kind: 'activityFee' as const, period, disciplineId: 'basket', amount: 20000 },
  ]);
  return {
    id: `pay-${memberId}-${paymentDate}`,
    receiptNumber: 1,
    memberId,
    method: 'cash',
    paymentDate,
    lines,
    total: 40000 * periods.length,
    createdBy: 'u1',
    createdAt: `${paymentDate}T12:00:00.000Z`,
    ...(annulled ? { annulment: { reason: 'x', annulledBy: 'u1', annulledAt: `${paymentDate}T13:00:00.000Z` } } : {}),
  };
}

export function person(id: string, memberNumber: string, overrides: Partial<StandingMember> = {}): StandingMember {
  return { id, memberNumber, firstName: `Nombre${memberNumber}`, lastName: `Apellido${memberNumber}`, status: 'active', ...overrides };
}

/** A mutable clock and sources (the standings over a temporary file, the deregistrations in PostgreSQL); the deregistration pass runs through the same repository. */
export async function setupStandings(members: StandingMember[], memberships: Membership[], payments: Payment[] = [], nowIso = '2026-11-05T15:00:00Z') {
  const dir = await mkdtemp(join(tmpdir(), 'standings-'));
  const file = join(dir, 'standings.json');
  const state = { now: new Date(nowIso), members, memberships, payments, pricing: config() };
  const repository = createJsonStandingRepository(file);
  const deregistrationRepository = createPgDeregistrationRepository(db.pool);
  const now = () => state.now;
  const sources = {
    members: { list: async () => state.members },
    memberships: { list: async () => state.memberships },
    payments: { list: async () => state.payments },
    pricing: { get: async () => state.pricing },
  };
  const deregistrations = createDeregistrationService({ repository: deregistrationRepository, ...sources, now });
  const service = createStandingService({ repository, ...sources, deregistrations, now });
  return { service, repository, deregistrations, deregistrationRepository, file, state, cleanup: () => rm(dir, { recursive: true, force: true }) };
}
