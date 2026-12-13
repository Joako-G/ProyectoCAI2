import { describe, expect, it } from 'vitest';
import { allowedCategoriesForAge, isBelowMinimumAge } from './member-category';
import { ageFromBirthDate } from './member-validation';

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

describe('ageFromBirthDate', () => {
  it('counts full years and not the birthday that has not come yet', () => {
    expect(ageFromBirthDate('2010-06-15', '2026-06-14')).toBe(15);
    expect(ageFromBirthDate('2010-06-15', '2026-06-15')).toBe(16);
  });

  it('is undefined for an empty, impossible or future birth date', () => {
    expect(ageFromBirthDate('', '2026-10-05')).toBeUndefined();
    expect(ageFromBirthDate('2001-02-30', '2026-10-05')).toBeUndefined();
    expect(ageFromBirthDate('2026-10-06', '2026-10-05')).toBeUndefined();
  });
});
