import { describe, expect, it } from 'vitest';
import { buildCampSeason } from '../test/fixtures';
import { campChargeAmount, campEndDate } from './camp-rules';

describe('campEndDate', () => {
  it('counts the start day as the first one', () => {
    expect(campEndDate('2026-12-14', 'fortnight')).toBe('2026-12-28');
    expect(campEndDate('2026-12-14', 'month')).toBe('2027-01-12');
  });

  it('is empty without a start date', () => {
    expect(campEndDate('', 'month')).toBe('');
  });
});

describe('campChargeAmount', () => {
  const season = buildCampSeason();

  it('takes the list price of the modality with no discount', () => {
    expect(campChargeAmount(season, 'fortnight', 'none')).toEqual({ listPrice: 120000, discountAmount: 0, amount: 120000 });
    expect(campChargeAmount(season, 'month', 'none')).toEqual({ listPrice: 220000, discountAmount: 0, amount: 220000 });
  });

  it('takes the fixed member and cash discounts', () => {
    expect(campChargeAmount(season, 'month', 'member').amount).toBe(200000);
    expect(campChargeAmount(season, 'fortnight', 'cash').amount).toBe(115000);
  });

  it('rounds the agreement percentage half up, like the server', () => {
    const odd = buildCampSeason({ fortnightPrice: 1005, agreementDiscountPercent: 10 });
    expect(campChargeAmount(odd, 'fortnight', 'agreement')).toEqual({ listPrice: 1005, discountAmount: 101, amount: 904 });
  });
});
