import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPricingConfigService } from '../../src/modules/payments/pricing-config.service.js';
import { DEFAULT_DEREGISTRATION_THRESHOLD } from '../../src/modules/payments/standing.js';
import {
  DEFAULT_CLASS_PASS_RULE,
  DEFAULT_PRORATION_RULE,
  DEFAULT_SURCHARGE_TIERS,
  DEFAULT_TARIFF,
} from '../../src/modules/payments/pricing.js';
import { ConflictError, NotFoundError, ValidationError } from '../../src/shared/errors.js';
import { TODAY, createTestContext, tariffFrom } from './pricing-config.helpers.js';

const cleanups: Array<() => Promise<void>> = [];

async function setup() {
  const context = await createTestContext();
  cleanups.push(context.cleanup);
  return context;
}

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

const DEFAULT_CONFIG = {
  tariffs: [DEFAULT_TARIFF],
  surchargeTiers: [...DEFAULT_SURCHARGE_TIERS],
  prorationRule: DEFAULT_PRORATION_RULE,
  classPassRule: DEFAULT_CLASS_PASS_RULE,
  deregistrationThreshold: DEFAULT_DEREGISTRATION_THRESHOLD,
};

describe('pricing configuration: defaults', () => {
  it('defaults the deregistration threshold to 2', () => {
    expect(DEFAULT_DEREGISTRATION_THRESHOLD).toBe(2);
  });

  it('returns the default configuration when nothing is stored, without storing it', async () => {
    const { service, hasStoredConfig } = await setup();
    expect(await service.get()).toEqual(DEFAULT_CONFIG);
    expect(await hasStoredConfig()).toBe(false);
  });

  it('keeps the defaults and adds the change on the first write', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2026-12', { activityFee: 25_000 }), 'user-test');
    const stored = await service.get();
    expect(stored.tariffs.map((tariff) => tariff.effectiveFrom)).toEqual(['2026-01', '2026-12']);
    expect(stored.surchargeTiers).toEqual(DEFAULT_SURCHARGE_TIERS);
    expect(stored.prorationRule).toEqual(DEFAULT_PRORATION_RULE);
  });
});

describe('pricing configuration: adding tariffs', () => {
  it('adds a future tariff and lists tariffs by effective date', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2027-02'), 'user-test');
    await service.addTariff(tariffFrom('2026-12', { socialFee: 30_000 }), 'user-test');
    const { tariffs } = await service.get();
    expect(tariffs.map((tariff) => tariff.effectiveFrom)).toEqual(['2026-01', '2026-12', '2027-02']);
  });

  it('allows a tariff starting in the current club month', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2026-10', { activityFee: 22_000 }), 'user-test');
    expect((await service.resolveForPeriod('2026-10')).tariff.activityFee).toBe(22_000);
  });

  it('rejects a tariff that starts in a past month and writes nothing', async () => {
    const { service, hasStoredConfig } = await setup();
    const error = await service.addTariff(tariffFrom('2026-09'), 'user-test').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).fieldErrors).toHaveProperty('effectiveFrom');
    expect(await hasStoredConfig()).toBe(false);
  });

  it('rejects a second tariff with the same effective date', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2026-12'), 'user-test');
    await expect(service.addTariff(tariffFrom('2026-12', { activityFee: 1 }), 'user-test')).rejects.toBeInstanceOf(ConflictError);
    expect((await service.get()).tariffs).toHaveLength(2);
  });

  it.each([
    ['negative amount', { socialFee: -1 }],
    ['decimal amount', { activityFee: 100.5 }],
    ['string amount', { enrollment: '20000' as unknown as number }],
    ['malformed period', { effectiveFrom: '2026-13' }],
  ])('rejects a tariff with a %s', async (_label, overrides) => {
    const { service, hasStoredConfig } = await setup();
    await expect(service.addTariff(tariffFrom('2026-12', overrides), 'user-test')).rejects.toBeInstanceOf(ValidationError);
    expect(await hasStoredConfig()).toBe(false);
  });
});

describe('pricing configuration: replacing tariffs', () => {
  it('replaces the amounts of a future tariff', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2026-12'), 'user-test');
    const replaced = await service.replaceTariff('2026-12', tariffFrom('2026-12', { activityFee: 30_000 }), 'user-test');
    expect(replaced.activityFee).toBe(30_000);
    expect((await service.resolveForPeriod('2026-12')).tariff.activityFee).toBe(30_000);
  });

  it('allows editing the tariff of the current month', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2026-10'), 'user-test');
    await service.replaceTariff('2026-10', tariffFrom('2026-10', { carnetReplacement: 4_000 }), 'user-test');
    expect((await service.resolveForPeriod('2026-10')).tariff.carnetReplacement).toBe(4_000);
  });

  it('refuses to replace a tariff of a past month', async () => {
    const { service } = await setup();
    await expect(service.replaceTariff('2026-01', tariffFrom('2026-01', { activityFee: 1 }), 'user-test')).rejects.toBeInstanceOf(ConflictError);
    expect((await service.get()).tariffs).toEqual([DEFAULT_TARIFF]);
  });

  it('rejects a body whose effective date differs from the target', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2026-12'), 'user-test');
    await expect(service.replaceTariff('2026-12', tariffFrom('2027-01'), 'user-test')).rejects.toBeInstanceOf(ValidationError);
  });

  it('answers not found for a tariff that does not exist and validates the period', async () => {
    const { service } = await setup();
    await expect(service.replaceTariff('2027-05', tariffFrom('2027-05'), 'user-test')).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.replaceTariff('soon', tariffFrom('2027-05'), 'user-test')).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects invalid amounts on replace and leaves the tariff as it was', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2026-12'), 'user-test');
    await expect(service.replaceTariff('2026-12', tariffFrom('2026-12', { socialFee: -5 }), 'user-test')).rejects.toBeInstanceOf(ValidationError);
    expect((await service.resolveForPeriod('2026-12')).tariff.socialFee).toBe(DEFAULT_TARIFF.socialFee);
  });
});

describe('pricing configuration: deleting tariffs', () => {
  it('deletes a future tariff', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2026-12'), 'user-test');
    await service.deleteTariff('2026-12', 'user-test');
    expect((await service.get()).tariffs).toEqual([DEFAULT_TARIFF]);
  });

  it('refuses to delete a tariff of a past month', async () => {
    const { service } = await setup();
    await expect(service.deleteTariff('2026-01', 'user-test')).rejects.toBeInstanceOf(ConflictError);
    expect((await service.get()).tariffs).toEqual([DEFAULT_TARIFF]);
  });

  it('deletes the current-month tariff when an earlier one still covers the month', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2026-10', { activityFee: 22_000 }), 'user-test');
    await service.deleteTariff('2026-10', 'user-test');
    expect((await service.resolveForPeriod('2026-10')).tariff).toEqual(DEFAULT_TARIFF);
  });

  it('refuses to delete the tariff that is the only one covering the current month', async () => {
    const { service, seed } = await setup();
    await seed({ ...DEFAULT_CONFIG, tariffs: [tariffFrom('2026-10')] });
    await service.addTariff(tariffFrom('2026-12'), 'user-test');
    await expect(service.deleteTariff('2026-10', 'user-test')).rejects.toBeInstanceOf(ConflictError);
    expect((await service.get()).tariffs.map((tariff) => tariff.effectiveFrom)).toEqual(['2026-10', '2026-12']);
  });

  it('answers not found for an unknown tariff', async () => {
    const { service } = await setup();
    await expect(service.deleteTariff('2027-05', 'user-test')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('pricing configuration: surcharge tiers and proration rule', () => {
  it('replaces the surcharge tiers', async () => {
    const { service } = await setup();
    const tiers = [{ fromDay: 1, amount: 0 }, { fromDay: 8, amount: 4_000 }];
    expect(await service.replaceSurchargeTiers(tiers, 'user-test')).toEqual(tiers);
    expect((await service.get()).surchargeTiers).toEqual(tiers);
  });

  it.each([
    ['empty', []],
    ['not starting on day 1', [{ fromDay: 2, amount: 0 }]],
    ['descending', [{ fromDay: 1, amount: 0 }, { fromDay: 20, amount: 1 }, { fromDay: 10, amount: 2 }]],
    ['with a negative amount', [{ fromDay: 1, amount: -1 }]],
    ['beyond the month', [{ fromDay: 1, amount: 0 }, { fromDay: 32, amount: 1 }]],
  ])('rejects tiers that are %s and writes nothing', async (_label, tiers) => {
    const { service, hasStoredConfig } = await setup();
    await expect(service.replaceSurchargeTiers(tiers, 'user-test')).rejects.toBeInstanceOf(ValidationError);
    expect(await hasStoredConfig()).toBe(false);
  });

  it('replaces the proration rule', async () => {
    const { service } = await setup();
    const rule = { afterDay: 20, feePercent: 60 };
    expect(await service.replaceProrationRule(rule, 'user-test')).toEqual(rule);
    expect((await service.get()).prorationRule).toEqual(rule);
  });

  it.each([
    { afterDay: 0, feePercent: 50 },
    { afterDay: 15, feePercent: 101 },
    { afterDay: 15, feePercent: 50.5 },
    { afterDay: 15, feePercent: -1 },
  ])('rejects the proration rule %j', async (rule) => {
    const { service, hasStoredConfig } = await setup();
    await expect(service.replaceProrationRule(rule, 'user-test')).rejects.toBeInstanceOf(ValidationError);
    expect(await hasStoredConfig()).toBe(false);
  });

  it('keeps tariffs untouched when tiers or the rule change', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2026-12'), 'user-test');
    await service.replaceSurchargeTiers([{ fromDay: 1, amount: 0 }], 'user-test');
    await service.replaceProrationRule({ afterDay: 10, feePercent: 70 }, 'user-test');
    expect((await service.get()).tariffs).toHaveLength(2);
  });
});

describe('pricing configuration: deregistration threshold', () => {
  it('replaces the threshold and returns the stored value', async () => {
    const { service } = await setup();
    expect(await service.replaceDeregistrationThreshold(3, 'user-test')).toBe(3);
    expect((await service.get()).deregistrationThreshold).toBe(3);
  });

  it.each([0, -1, 1.5, Number.NaN, '2', null, undefined])('rejects the threshold %j and writes nothing', async (value) => {
    const { service, hasStoredConfig } = await setup();
    await expect(service.replaceDeregistrationThreshold(value as number, 'user-test')).rejects.toBeInstanceOf(ValidationError);
    expect(await hasStoredConfig()).toBe(false);
  });

  it('audits the change as an update of the threshold', async () => {
    const context = await setup();
    const record = vi.fn(async () => undefined);
    const service = createPricingConfigService({ repository: context.repository, audit: { record }, now: () => TODAY });
    await service.replaceDeregistrationThreshold(4, 'user-test');
    expect(record).toHaveBeenCalledWith({
      actorId: 'user-test',
      action: 'update',
      entityType: 'deregistration_threshold',
      entityId: 'deregistration_threshold',
      changedFields: ['deregistrationThreshold'],
    });
  });
});

describe('pricing configuration: resolveForPeriod', () => {
  it('picks the tariff in force on each side of a price change, with tiers and rule', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2026-12', { activityFee: 25_000 }), 'user-test');
    const before = await service.resolveForPeriod('2026-11');
    const after = await service.resolveForPeriod('2026-12');
    expect(before.tariff.activityFee).toBe(DEFAULT_TARIFF.activityFee);
    expect(after.tariff.activityFee).toBe(25_000);
    expect(after.surchargeTiers).toEqual(DEFAULT_SURCHARGE_TIERS);
    expect(after.prorationRule).toEqual(DEFAULT_PRORATION_RULE);
  });

  it('keeps answering past months with the tariff they were charged at', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2026-12', { activityFee: 25_000 }), 'user-test');
    expect((await service.resolveForPeriod('2026-03')).tariff).toEqual(DEFAULT_TARIFF);
  });

  it('answers not found before any tariff and rejects a malformed period', async () => {
    const { service } = await setup();
    await expect(service.resolveForPeriod('2025-12')).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.resolveForPeriod('2026/10')).rejects.toBeInstanceOf(ValidationError);
  });
});

// What the repository refuses to read or change is covered by its contract (tests/payments/pricing-config.contract.ts).
describe('pricing configuration: concurrent writes', () => {
  it('keeps every change when writes run concurrently', async () => {
    const { service } = await setup();
    const periods = ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04'];
    await Promise.all([
      ...periods.map((period) => service.addTariff(tariffFrom(period), 'user-test')),
      service.replaceSurchargeTiers([{ fromDay: 1, amount: 0 }, { fromDay: 5, amount: 1_000 }], 'user-test'),
      service.replaceProrationRule({ afterDay: 12, feePercent: 40 }, 'user-test'),
    ]);
    const stored = await service.get();
    expect(stored.tariffs).toHaveLength(periods.length + 1);
    expect(stored.surchargeTiers).toHaveLength(2);
    expect(stored.prorationRule).toEqual({ afterDay: 12, feePercent: 40 });
  });
});

describe('pricing configuration: enrolling by class', () => {
  it('replaces the rule and leaves everything else untouched', async () => {
    const { service } = await setup();
    const before = await service.get();
    expect(before.classPassRule).toEqual(DEFAULT_CLASS_PASS_RULE);
    expect(await service.replaceClassPassRule({ lastDays: 4, disciplinePercent: 60 }, 'u1')).toEqual({ lastDays: 4, disciplinePercent: 60 });
    expect(await service.get()).toEqual({ ...before, classPassRule: { lastDays: 4, disciplinePercent: 60 } });
  });

  it.each([
    { lastDays: 0, disciplinePercent: 50 },
    { lastDays: 32, disciplinePercent: 50 },
    { lastDays: 5, disciplinePercent: 101 },
    { lastDays: 5, disciplinePercent: -1 },
    { lastDays: 2.5, disciplinePercent: 50 },
  ])('rejects %o', async (rule) => {
    const { service } = await setup();
    await expect(service.replaceClassPassRule(rule, 'u1')).rejects.toBeInstanceOf(ValidationError);
  });

  it('keeps the class price of a tariff, and lets a tariff have none', async () => {
    const { service } = await setup();
    await service.addTariff(tariffFrom('2026-11', { classPrice: 10_000 }), 'u1');
    await service.addTariff(tariffFrom('2026-12'), 'u1');
    const { tariffs } = await service.get();
    expect(tariffs.find(({ effectiveFrom }) => effectiveFrom === '2026-11')).toHaveProperty('classPrice', 10_000);
    expect(tariffs.find(({ effectiveFrom }) => effectiveFrom === '2026-12')).not.toHaveProperty('classPrice');
  });

  it.each([0, -1, 10.5])('rejects a class price of %s', async (classPrice) => {
    const { service } = await setup();
    await expect(service.addTariff(tariffFrom('2026-11', { classPrice }), 'u1')).rejects.toBeInstanceOf(ValidationError);
  });
});
