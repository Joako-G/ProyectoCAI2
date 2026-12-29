import { ValidationError } from '../../shared/errors.js';
import type { PricingConfig } from './pricing-config.types.js';
import { DEFAULT_DEREGISTRATION_THRESHOLD } from './standing.js';
import {
  DEFAULT_CLASS_PASS_RULE,
  DEFAULT_PRORATION_RULE,
  DEFAULT_SURCHARGE_TIERS,
  DEFAULT_TARIFF,
  assertClassPassRule,
  assertDeregistrationThreshold,
  assertProrationRule,
  assertSurchargeTiers,
  assertTariffs,
} from './pricing.js';

/** What the club charges until someone saves a configuration: the stored state of a store with nothing in it. */
export function defaultPricingConfig(): PricingConfig {
  return {
    tariffs: [DEFAULT_TARIFF],
    surchargeTiers: [...DEFAULT_SURCHARGE_TIERS],
    prorationRule: DEFAULT_PRORATION_RULE,
    classPassRule: DEFAULT_CLASS_PASS_RULE,
    deregistrationThreshold: DEFAULT_DEREGISTRATION_THRESHOLD,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Checks a stored configuration before anyone reads or changes it: a parsed-but-wrong value must never reach a
 * mutation, because writing back would destroy it. `source` names where the value came from, for the message.
 */
export function assertPricingConfig(value: unknown, source: string): PricingConfig {
  const reject = (reason: string): never => {
    throw new Error(`Invalid pricing config ${source}: ${reason}`);
  };
  if (!isRecord(value)) return reject('it must contain a JSON object');
  const { tariffs, surchargeTiers, prorationRule } = value;
  if (!Array.isArray(tariffs) || tariffs.length === 0) return reject('tariffs must be a non-empty array');
  if (!Array.isArray(surchargeTiers)) return reject('surchargeTiers must be an array');
  if (!isRecord(prorationRule)) return reject('prorationRule must be an object');
  if (!tariffs.every(isRecord) || !surchargeTiers.every(isRecord)) return reject('tariffs and tiers must be objects');
  const classPassRule = value.classPassRule ?? DEFAULT_CLASS_PASS_RULE;
  if (!isRecord(classPassRule)) return reject('classPassRule must be an object');
  // A file written before the threshold or the class rule existed keeps loading: the default applies until someone saves one.
  const config = {
    ...(value as unknown as PricingConfig),
    classPassRule,
    deregistrationThreshold: value.deregistrationThreshold ?? DEFAULT_DEREGISTRATION_THRESHOLD,
  } as unknown as PricingConfig;
  try {
    assertTariffs(config.tariffs);
    assertSurchargeTiers(config.surchargeTiers);
    assertProrationRule(config.prorationRule);
    assertClassPassRule(config.classPassRule);
    assertDeregistrationThreshold(config.deregistrationThreshold);
  } catch (error) {
    if (error instanceof ValidationError) return reject(Object.values(error.fieldErrors).join('; '));
    throw error;
  }
  return config;
}
