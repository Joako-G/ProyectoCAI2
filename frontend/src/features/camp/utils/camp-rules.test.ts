import { describe, expect, it } from 'vitest';
import { buildCampSeason, DAILY_RATE } from '../test/fixtures';
import type { CampSeason } from '../types/camp';
import { campChargeAmount, campDays, campPeriod } from './camp-rules';

const week = { unit: 'days', days: 7 } as const;
const fortnight = { unit: 'days', days: 15 } as const;
const month = { unit: 'month' } as const;

describe('campPeriod', () => {
  const seasonEnd = '2027-02-28';

  it('counts the start day as the first one', () => {
    expect(campPeriod('2026-12-14', week, seasonEnd)).toEqual({ endsOn: '2026-12-20', days: 7, fullDays: 7 });
    expect(campPeriod('2026-12-14', fortnight, seasonEnd)).toEqual({ endsOn: '2026-12-28', days: 15, fullDays: 15 });
  });

  it('ends a whole month on the last day of the month it starts in', () => {
    expect(campPeriod('2027-01-01', month, seasonEnd)).toEqual({ endsOn: '2027-01-31', days: 31, fullDays: 31 });
    expect(campPeriod('2027-01-20', month, seasonEnd)).toEqual({ endsOn: '2027-01-31', days: 12, fullDays: 31 });
    expect(campPeriod('2026-12-14', month)).toEqual({ endsOn: '2026-12-31', days: 18, fullDays: 31 });
  });

  it('ends with the season at the latest', () => {
    expect(campPeriod('2027-02-15', fortnight, seasonEnd)).toEqual({ endsOn: '2027-02-28', days: 14, fullDays: 15 });
    expect(campPeriod('2027-02-01', month, '2027-02-19')).toEqual({ endsOn: '2027-02-19', days: 19, fullDays: 28 });
  });

  it('is empty without a start date, after the season, or when the secretary picks the last day', () => {
    expect(campPeriod('', month, seasonEnd)).toBeUndefined();
    expect(campPeriod('2027-03-01', month, seasonEnd)).toBeUndefined();
    expect(campPeriod('2027-01-04', DAILY_RATE, seasonEnd)).toBeUndefined();
  });
});

describe('campDays', () => {
  it('counts Monday to Friday, both ends included', () => {
    expect(campDays('2027-01-04', '2027-01-04')).toBe(1);
    expect(campDays('2027-01-04', '2027-01-15')).toBe(10);
    expect(campDays('2027-01-08', '2027-01-11')).toBe(2);
  });
});

describe('campChargeAmount', () => {
  const stay = (modality: string) => ({ modality, startsOn: '2027-01-04', endsOn: '2027-01-15' });
  const charge = (season: CampSeason, modality: string, discount: string) => campChargeAmount(season, stay(modality), discount);
  const season = buildCampSeason();

  it('takes the price of the modality with no discount', () => {
    expect(charge(season, 'week', 'none')).toEqual({ listPrice: 70000, discountAmount: 0, amount: 70000 });
    expect(charge(season, 'month', 'none')).toEqual({ listPrice: 220000, discountAmount: 0, amount: 220000 });
  });

  it('charges each day of a price per day', () => {
    expect(charge(buildCampSeason({ rates: [DAILY_RATE] }), 'daily', 'none')?.listPrice).toBe(120000);
  });

  it('takes the fixed discounts and rounds a percentage half up, like the server', () => {
    expect(charge(season, 'month', 'member')?.amount).toBe(200000);
    expect(charge(season, 'fortnight', 'cash')?.amount).toBe(115000);
    const odd = buildCampSeason({
      rates: [{ id: 'week', name: 'Semana', price: 1005, unit: 'days', days: 7 }],
      discounts: [{ id: 'ten', name: 'Diez', kind: 'percent', value: 10, condition: 'none' }],
    });
    expect(charge(odd, 'week', 'ten')).toEqual({ listPrice: 1005, discountAmount: 101, amount: 904 });
  });

  it('has no amount when the season no longer has the price', () => {
    expect(charge(season, 'removed', 'none')).toBeUndefined();
  });
});
