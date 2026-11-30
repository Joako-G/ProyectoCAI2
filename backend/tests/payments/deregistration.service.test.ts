import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDeregistrationService } from '../../src/modules/payments/deregistration.service.js';
import { createJsonDeregistrationRepository } from '../../src/modules/payments/json-deregistration.repository.js';
import type { DeregistrationRecord } from '../../src/modules/payments/deregistration.types.js';
import type { ChargeLine } from '../../src/modules/payments/charge.types.js';
import type { Payment } from '../../src/modules/payments/payment.types.js';
import type { Membership } from '../../src/modules/memberships/membership.types.js';
import type { PricingConfig } from '../../src/modules/payments/pricing-config.types.js';
import { DEFAULT_PRORATION_RULE, DEFAULT_SURCHARGE_TIERS, DEFAULT_TARIFF } from '../../src/modules/payments/pricing.js';

/** 2026-11-28 in the club time zone. */
const TODAY = new Date('2026-11-28T15:00:00Z');
const dirs: string[] = [];

afterEach(async () => {
  while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true });
});

function config(deregistrationThreshold = 2): PricingConfig {
  return { tariffs: [DEFAULT_TARIFF], surchargeTiers: [...DEFAULT_SURCHARGE_TIERS], prorationRule: DEFAULT_PRORATION_RULE, deregistrationThreshold };
}

function basket(memberId: string, startDate: string): Membership {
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

function paid(memberId: string, paymentDate: string, periods: string[]): Payment {
  const lines: ChargeLine[] = periods.flatMap((period) => [
    { kind: 'socialFee' as const, period, amount: 20000 },
    { kind: 'activityFee' as const, period, disciplineId: 'basket', amount: 20000 },
  ]);
  return { id: `pay-${memberId}-${paymentDate}`, receiptNumber: 1, memberId, method: 'cash', paymentDate, lines, total: 40000 * periods.length, createdBy: 'u1', createdAt: `${paymentDate}T12:00:00.000Z` };
}

type Member = { id: string; status: 'active' | 'inactive'; deactivation?: { date: string } };

async function setup(members: Member[], memberships: Membership[], payments: Payment[] = [], pricing: PricingConfig = config(), now = TODAY) {
  const dir = await mkdtemp(join(tmpdir(), 'deregistrations-'));
  dirs.push(dir);
  const file = join(dir, 'deregistrations.json');
  const repository = createJsonDeregistrationRepository(file);
  const state = { pricing, payments };
  const service = createDeregistrationService({
    repository,
    members: { list: async () => members },
    memberships: { list: async () => memberships },
    payments: { list: async () => state.payments },
    pricing: { get: async () => state.pricing },
    now: () => now,
  });
  return { service, repository, file, state };
}

describe('deregistration evaluation', () => {
  it('records a member who is deregistered with the reconstructed date, not the evaluation date', async () => {
    const { service, repository } = await setup([{ id: 'm1', status: 'active' }], [basket('m1', '2026-07-01')]);
    const { recorded } = await service.evaluate();
    expect(recorded).toEqual([{ memberId: 'm1', deregisteredOn: '2026-08-11', frozenThrough: '2026-08', recordedAt: TODAY.toISOString(), closedOn: null }]);
    expect(await repository.list()).toEqual(recorded);
  });

  it('migrates a member already deregistered under the old rule on the first run', async () => {
    // Four months unpaid, never recorded: the stored date is when the second month fell due, not today.
    const { service } = await setup([{ id: 'm1', status: 'active' }], [basket('m1', '2026-07-01')], [paid('m1', '2026-07-05', ['2026-07'])]);
    const { recorded } = await service.evaluate();
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ deregisteredOn: '2026-09-11', frozenThrough: '2026-09' });
  });

  it('records nobody who is up to date, a debtor, inactive or new', async () => {
    const members: Member[] = [
      { id: 'ok', status: 'active' },
      { id: 'debtor', status: 'active' },
      { id: 'gone', status: 'inactive', deactivation: { date: '2026-09-20' } },
      { id: 'newcomer', status: 'active' },
    ];
    const memberships = [basket('ok', '2026-07-01'), basket('debtor', '2026-07-01'), basket('gone', '2026-07-01'), basket('newcomer', '2026-11-01')];
    const payments = [paid('ok', '2026-11-02', ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']), paid('debtor', '2026-11-02', ['2026-07', '2026-08', '2026-09', '2026-10'])];
    const { service } = await setup(members, memberships, payments);
    expect((await service.evaluate()).recorded).toEqual([]);
  });

  it('does not count the current month before it is due', async () => {
    // On 11-05 October is due and November is not: one due month, a debtor.
    const { service } = await setup([{ id: 'm1', status: 'active' }], [basket('m1', '2026-10-01')], [], config(), new Date('2026-11-05T15:00:00Z'));
    expect((await service.evaluate()).recorded).toEqual([]);
  });

  it('is idempotent: a second run records nothing and the file keeps one open record', async () => {
    const { service, file } = await setup([{ id: 'm1', status: 'active' }], [basket('m1', '2026-07-01')]);
    expect((await service.evaluate()).recorded).toHaveLength(1);
    expect((await service.evaluate()).recorded).toEqual([]);
    expect(JSON.parse(await readFile(file, 'utf8'))).toHaveLength(1);
  });

  it('does not record again, or rewrite the open record, after the threshold changes or old months are paid', async () => {
    const { service, repository, state } = await setup([{ id: 'm1', status: 'active' }], [basket('m1', '2026-07-01')]);
    await service.evaluate();
    const before = await repository.list();
    state.pricing = config(5);
    expect((await service.evaluate()).recorded).toEqual([]);
    state.payments = [paid('m1', '2026-11-28', ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'])];
    expect((await service.evaluate()).recorded).toEqual([]);
    expect(await repository.list()).toEqual(before);
  });

  it('uses the threshold in force when the record is made', async () => {
    const { service } = await setup([{ id: 'm1', status: 'active' }], [basket('m1', '2026-07-01')], [], config(3));
    expect((await service.evaluate()).recorded[0]).toMatchObject({ deregisteredOn: '2026-09-11', frozenThrough: '2026-09' });
  });

  it('opens a new record for a member whose earlier record was closed', async () => {
    const { service, repository, file } = await setup([{ id: 'm1', status: 'active' }], [basket('m1', '2026-07-01')]);
    const closed: DeregistrationRecord = { memberId: 'm1', deregisteredOn: '2026-02-11', frozenThrough: '2026-02', recordedAt: '2026-03-01T00:00:00.000Z', closedOn: '2026-04-02' };
    await writeFile(file, JSON.stringify([closed]), 'utf8');
    expect((await service.evaluate()).recorded).toHaveLength(1);
    expect(await repository.list()).toHaveLength(2);
  });

  it('evaluates one member on demand through the same path', async () => {
    const { service } = await setup([{ id: 'm1', status: 'active' }, { id: 'm2', status: 'active' }], [basket('m1', '2026-07-01'), basket('m2', '2026-07-01')]);
    expect((await service.evaluateMember('m1')).map((entry) => entry.memberId)).toEqual(['m1']);
    expect((await service.evaluateMember('m1'))).toEqual([]);
    expect((await service.evaluateMember('unknown'))).toEqual([]);
    expect((await service.list()).map((entry) => entry.memberId)).toEqual(['m1']);
  });
});

describe('the deregistrations repository', () => {
  it('opens a record only when the member has no open one', async () => {
    const { repository } = await setup([], []);
    const record: DeregistrationRecord = { memberId: 'm1', deregisteredOn: '2026-08-11', frozenThrough: '2026-08', recordedAt: TODAY.toISOString(), closedOn: null };
    expect(await repository.openIfAbsent(record)).toBe(true);
    expect(await repository.openIfAbsent({ ...record, deregisteredOn: '2026-09-11' })).toBe(false);
    expect(await repository.list()).toEqual([record]);
  });

  it('reads a missing file as no records and refuses a malformed one without overwriting it', async () => {
    const { repository, file } = await setup([], []);
    expect(await repository.list()).toEqual([]);
    await writeFile(file, JSON.stringify({ not: 'an array' }), 'utf8');
    await expect(repository.list()).rejects.toThrow(/Invalid deregistrations file/);
    await expect(repository.openIfAbsent({ memberId: 'm1', deregisteredOn: '2026-08-11', frozenThrough: '2026-08', recordedAt: 'x' })).rejects.toThrow();
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ not: 'an array' });
  });
});
