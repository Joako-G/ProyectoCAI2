import { createJsonStore } from '../../database/json-store.js';
import type { PricingConfigRepository } from './pricing-config.repository.js';
import { assertPricingConfig, defaultPricingConfig } from './pricing-config.shape.js';
import type { PricingConfig } from './pricing-config.types.js';

export function createJsonPricingConfigRepository(filePath: string): PricingConfigRepository {
  const store = createJsonStore<PricingConfig>(filePath, defaultPricingConfig());
  const assertConfig = (value: unknown) => assertPricingConfig(value, `file ${filePath}`);

  return {
    read: async () => assertConfig(await store.read()),
    async mutate(change) {
      let result!: ReturnType<typeof change>['result'];
      await store.update((current) => {
        const outcome = change(assertConfig(current));
        result = outcome.result;
        return outcome.config;
      });
      return result;
    },
  };
}
