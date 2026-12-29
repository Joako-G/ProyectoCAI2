import { describe, expect, it } from 'vitest';
import type { PricingConfigRepository } from '../../src/modules/payments/pricing-config.repository.js';
import type { PricingConfig } from '../../src/modules/payments/pricing-config.types.js';
import { DEFAULT_DEREGISTRATION_THRESHOLD } from '../../src/modules/payments/standing.js';
import { DEFAULT_CLASS_PASS_RULE, DEFAULT_PRORATION_RULE, DEFAULT_SURCHARGE_TIERS, DEFAULT_TARIFF } from '../../src/modules/payments/pricing.js';

const tariffFrom = (effectiveFrom: string) => ({ ...DEFAULT_TARIFF, effectiveFrom });

/**
 * What the contract needs from an implementation besides the repository itself: a way to put an exact stored state in
 * place (including a broken one), to read back what is stored, and to say whether anything is stored at all.
 */
export interface PricingConfigContractHarness {
  /** A repository over the shared storage; every call must see what the others wrote. */
  repository(): PricingConfigRepository;
  seed(config: PricingConfig): Promise<void>;
  /** The stored configuration, or `undefined` when nothing has ever been written. */
  stored(): Promise<PricingConfig | undefined>;
}

export const DEFAULT_CONFIG: PricingConfig = {
  tariffs: [DEFAULT_TARIFF],
  surchargeTiers: [...DEFAULT_SURCHARGE_TIERS],
  prorationRule: DEFAULT_PRORATION_RULE,
  classPassRule: DEFAULT_CLASS_PASS_RULE,
  deregistrationThreshold: DEFAULT_DEREGISTRATION_THRESHOLD,
};

const addTariff = (effectiveFrom: string) => (config: PricingConfig) => ({
  config: { ...config, tariffs: [...config.tariffs, tariffFrom(effectiveFrom)] },
  result: effectiveFrom,
});

/** The behavior every PricingConfigRepository must have. Run it against each implementation. */
export function pricingConfigContract(harness: PricingConfigContractHarness): void {
  describe('reading', () => {
    it('answers the default configuration when nothing is stored, without storing it', async () => {
      expect(await harness.repository().read()).toEqual(DEFAULT_CONFIG);
      expect(await harness.stored()).toBeUndefined();
    });

    it('answers what was stored, through another repository instance', async () => {
      const config = { ...DEFAULT_CONFIG, deregistrationThreshold: 4, prorationRule: { afterDay: 20, feePercent: 60 } };
      await harness.seed(config);
      expect(await harness.repository().read()).toEqual(config);
    });
  });

  describe('mutating', () => {
    it('keeps the defaults and adds the change on the first write', async () => {
      await harness.repository().mutate(addTariff('2026-12'));
      const stored = await harness.stored();
      expect(stored?.tariffs.map((tariff) => tariff.effectiveFrom)).toEqual(['2026-01', '2026-12']);
      expect(stored?.surchargeTiers).toEqual(DEFAULT_SURCHARGE_TIERS);
      expect(stored?.prorationRule).toEqual(DEFAULT_PRORATION_RULE);
      expect(stored?.deregistrationThreshold).toBe(DEFAULT_DEREGISTRATION_THRESHOLD);
    });

    it('returns the result of the change and persists the new configuration', async () => {
      const repository = harness.repository();
      expect(await repository.mutate(addTariff('2026-12'))).toBe('2026-12');
      expect((await harness.repository().read()).tariffs).toHaveLength(2);
    });

    it('writes nothing and rethrows when the change throws', async () => {
      const failure = new Error('refused');
      await expect(harness.repository().mutate(() => { throw failure; })).rejects.toBe(failure);
      expect(await harness.stored()).toBeUndefined();
    });

    it('leaves a stored configuration as it was when the change throws', async () => {
      await harness.seed({ ...DEFAULT_CONFIG, deregistrationThreshold: 5 });
      await expect(harness.repository().mutate(() => { throw new Error('refused'); })).rejects.toThrow('refused');
      expect(await harness.stored()).toEqual({ ...DEFAULT_CONFIG, deregistrationThreshold: 5 });
    });

    it('changes one field and keeps the others', async () => {
      await harness.seed({ ...DEFAULT_CONFIG, deregistrationThreshold: 5 });
      await harness.repository().mutate((config) => ({ config: { ...config, prorationRule: { afterDay: 10, feePercent: 70 } }, result: undefined }));
      expect(await harness.stored()).toEqual({ ...DEFAULT_CONFIG, deregistrationThreshold: 5, prorationRule: { afterDay: 10, feePercent: 70 } });
    });

    it('applies every change when writes run concurrently, with none lost', async () => {
      const periods = ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04'];
      await Promise.all([
        ...periods.map((period) => harness.repository().mutate(addTariff(period))),
        harness.repository().mutate((config) => ({ config: { ...config, surchargeTiers: [{ fromDay: 1, amount: 0 }, { fromDay: 5, amount: 1_000 }] }, result: undefined })),
        harness.repository().mutate((config) => ({ config: { ...config, prorationRule: { afterDay: 12, feePercent: 40 } }, result: undefined })),
      ]);
      const stored = await harness.stored();
      expect(stored?.tariffs).toHaveLength(periods.length + 1);
      expect(stored?.surchargeTiers).toHaveLength(2);
      expect(stored?.prorationRule).toEqual({ afterDay: 12, feePercent: 40 });
      expect(await harness.repository().read()).toEqual(stored);
    });
  });

  describe('a stored configuration that is not valid', () => {
    const broken: Array<[string, PricingConfig]> = [
      ['no tariffs', { ...DEFAULT_CONFIG, tariffs: [] }],
      ['a malformed tariff', { ...DEFAULT_CONFIG, tariffs: [{ effectiveFrom: '2026-01' } as never] }],
      ['duplicate tariff dates', { ...DEFAULT_CONFIG, tariffs: [DEFAULT_TARIFF, DEFAULT_TARIFF] }],
      ['invalid tiers', { ...DEFAULT_CONFIG, surchargeTiers: [{ fromDay: 5, amount: 0 }] }],
      // An invalid threshold is not here: PostgreSQL refuses to store one (a CHECK), so only the JSON file can hold it.
    ];

    it.each(broken)('is refused with %s, for reading and for changing, and left untouched', async (_label, config) => {
      await harness.seed(config);
      await expect(harness.repository().read()).rejects.toThrow(/invalid pricing config/i);
      await expect(harness.repository().mutate(addTariff('2026-12'))).rejects.toThrow(/invalid pricing config/i);
      expect(await harness.stored()).toEqual(config);
    });
  });
}
