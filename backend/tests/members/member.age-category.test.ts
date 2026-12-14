import { describe, expect, it } from 'vitest';
import { ageOn, allowedCategoriesForAge, isBelowMinimumAge } from '../../src/modules/members/member.age-category.js';

describe('ageOn', () => {
  it('counts full years and not the birthday that has not come yet', () => {
    expect(ageOn('2010-06-15', '2026-06-14')).toBe(15);
    expect(ageOn('2010-06-15', '2026-06-15')).toBe(16);
    expect(ageOn('2010-06-15', '2027-01-01')).toBe(16);
  });

  it('counts a Feb 29 birthday as March 1 in a non-leap year', () => {
    expect(ageOn('2008-02-29', '2026-02-28')).toBe(17);
    expect(ageOn('2008-02-29', '2026-03-01')).toBe(18);
    expect(ageOn('2008-02-29', '2028-02-28')).toBe(19);
    expect(ageOn('2008-02-29', '2028-02-29')).toBe(20);
  });
});

describe('allowedCategoriesForAge', () => {
  it.each([
    [0, []],
    [1, []],
    [2, ['Infantil']],
    [12, ['Infantil']],
    [13, ['Cadete']],
    [17, ['Cadete']],
    [18, ['Mayor']],
    [64, ['Mayor']],
    [65, ['Mayor', 'Vitalicia']],
    [90, ['Mayor', 'Vitalicia']],
  ])('allows for age %i: %j', (age, expected) => {
    expect(allowedCategoriesForAge(age)).toEqual(expected);
  });
});

describe('isBelowMinimumAge', () => {
  it('rejects 1 and accepts 2', () => {
    expect(isBelowMinimumAge(1)).toBe(true);
    expect(isBelowMinimumAge(2)).toBe(false);
  });
});
