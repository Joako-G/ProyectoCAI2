import { describe, expect, it } from 'vitest';
import { buildCampSeason } from '../test/fixtures';
import { campChargeAmount, campPeriod } from './camp-rules';

describe('campPeriod', () => {
  const seasonEnd = '2027-02-28';

  it('counts the start day as the first one', () => {
    expect(campPeriod('2026-12-14', 'week', seasonEnd)).toEqual({ endsOn: '2026-12-20', days: 7, fullDays: 7 });
    expect(campPeriod('2026-12-14', 'fortnight', seasonEnd)).toEqual({ endsOn: '2026-12-28', days: 15, fullDays: 15 });
    expect(campPeriod('2026-12-14', 'month', seasonEnd)).toEqual({ endsOn: '2027-01-12', days: 30, fullDays: 30 });
  });

  it('ends with the season at the latest', () => {
    expect(campPeriod('2027-01-30', 'month', seasonEnd)).toEqual({ endsOn: '2027-02-28', days: 30, fullDays: 30 });
    expect(campPeriod('2027-02-15', 'month', seasonEnd)).toEqual({ endsOn: '2027-02-28', days: 14, fullDays: 30 });
  });

  it('is empty without a start date or after the season', () => {
    expect(campPeriod('', 'month', seasonEnd)).toBeUndefined();
    expect(campPeriod('2027-03-01', 'month', seasonEnd)).toBeUndefined();
  });
});

describe('campChargeAmount', () => {
  const season = buildCampSeason();

  it('takes the list price of the modality with no discount', () => {
    expect(campChargeAmount(season, 'week', 'none')).toEqual({ listPrice: 70000, discountAmount: 0, amount: 70000 });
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
