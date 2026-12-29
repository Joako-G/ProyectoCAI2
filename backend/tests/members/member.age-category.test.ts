import { describe, expect, it } from 'vitest';
import { ageOn, allowedCategoriesForAge, isBelowMinimumAge } from '../../src/modules/members/member.age-category.js';
import { retiredClubCategories } from './helpers.js';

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

// The club's retired hardcoded rule, now expressed as rows. Every expectation below is the one the union-based
// version had, so the same ages still land in the same categories once the rule is data.
describe('allowedCategoriesForAge, with the club\'s retired four as rows', () => {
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
    expect(allowedCategoriesForAge(age, retiredClubCategories)).toEqual(expected);
  });
});

describe('allowedCategoriesForAge, with what the federation may send', () => {
  const federation = [
    { name: 'U13', status: 'active' as const, minAge: 12, maxAge: 13 },
    { name: 'U15', status: 'active' as const, minAge: 14, maxAge: 15 },
  ];

  it('allows the secretary\'s U13 example for a 12 and a 13 year old', () => {
    expect(allowedCategoriesForAge(12, federation)).toEqual(['U13']);
    expect(allowedCategoriesForAge(13, federation)).toEqual(['U13']);
  });

  it('allows nothing for an age no category covers, so the gap is visible instead of guessed', () => {
    expect(allowedCategoriesForAge(16, federation)).toEqual([]);
  });

  it('allows nothing at all while the table is empty', () => {
    expect(allowedCategoriesForAge(30, [])).toEqual([]);
  });

  it('never offers a retired category', () => {
    const retired = [{ name: 'Cadete', status: 'inactive' as const, minAge: 13, maxAge: 17 }];
    expect(allowedCategoriesForAge(15, retired)).toEqual([]);
  });

  it('keeps the order the categories were given in, not the order of the ages', () => {
    const reversed = [...retiredClubCategories].reverse();
    expect(allowedCategoriesForAge(65, reversed)).toEqual(['Vitalicia', 'Mayor']);
  });
});

describe('isBelowMinimumAge', () => {
  it('rejects 1 and accepts 2', () => {
    expect(isBelowMinimumAge(1)).toBe(true);
    expect(isBelowMinimumAge(2)).toBe(false);
  });
});
