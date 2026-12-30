import { toIsoDate } from '../../shared/date.js';
import { coversFully, type FeeBenefit, type FeeBenefitSource } from '../payments/fee-benefit.js';
import type { PricingConfig } from '../payments/pricing-config.types.js';
import { resolveTariff } from '../payments/pricing.js';
import type { Tariff } from '../payments/pricing.types.js';
import type { ScholarshipRepository } from './scholarship.repository.js';
import type { Scholarship } from './scholarship.types.js';

type BenefitTerms = Pick<Scholarship, 'memberId' | 'name' | 'from' | 'through' | 'coverage' | 'surcharge'>;

/** A scholarship as the payments module reads it, with what it covers in full at `tariff`. */
export function toBenefit({ memberId, name, from, through, coverage, surcharge }: BenefitTerms, tariff: Tariff): FeeBenefit {
  return {
    memberId,
    name,
    from,
    through,
    coverage,
    surcharge,
    waives: {
      socialFee: coversFully(coverage.socialFee, tariff.socialFee),
      activityFee: coversFully(coverage.activityFee, tariff.activityFee),
    },
  };
}

export interface FeeBenefitSourceDeps {
  repository: Pick<ScholarshipRepository, 'list'>;
  pricing: { get(): Promise<PricingConfig> };
  now?: () => Date;
}

/** Every scholarship that was not annulled, for the services that derive what a member owes. */
export function createFeeBenefitSource({ repository, pricing, now = () => new Date() }: FeeBenefitSourceDeps): FeeBenefitSource {
  return {
    async list() {
      const live = (await repository.list()).filter((grant) => !grant.annulledAt);
      // Without scholars there is nothing to price, so the tariffs are not read.
      if (live.length === 0) return [];
      const tariff = resolveTariff((await pricing.get()).tariffs, toIsoDate(now()).slice(0, 7));
      return live.map((grant) => toBenefit(grant, tariff));
    },
  };
}
