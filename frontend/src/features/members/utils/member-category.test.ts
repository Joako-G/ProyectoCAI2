import { describe, expect, it } from 'vitest';
import { buildCategory, retiredClubCategories } from '../../categories/test/fixtures';
import { allowedCategoriesForAge, categoryCoversAge, categoryOptionsFor, isBelowMinimumAge } from './member-category';
import { ageFromBirthDate } from './member-validation';

describe('allowedCategoriesForAge', () => {
  // The exact expectations the hardcoded version had, now answered from rows: proof the rule did not drift.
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

  it('allows what the federation sent, with no hardcoded name left', () => {
    const federation = [
      buildCategory({ id: 'u13', name: 'U13', minAge: 12, maxAge: 13 }),
      buildCategory({ id: 'u15', name: 'U15', minAge: 14, maxAge: 15 }),
    ];
    expect(allowedCategoriesForAge(13, federation)).toEqual(['U13']);
    expect(allowedCategoriesForAge(14, federation)).toEqual(['U15']);
  });

  it('allows none in an age the categories leave uncovered, instead of guessing one', () => {
    expect(allowedCategoriesForAge(30, [buildCategory({ minAge: 12, maxAge: 13 })])).toEqual([]);
  });

  it('allows none while the club has no categories loaded', () => {
    expect(allowedCategoriesForAge(20, [])).toEqual([]);
  });

  it('leaves a retired category out, however well the age fits', () => {
    expect(allowedCategoriesForAge(13, [buildCategory({ minAge: 12, maxAge: 13, status: 'inactive' })])).toEqual([]);
  });

  it('keeps the order the server sent, so the form lists them as Configuración does', () => {
    const categories = [
      buildCategory({ id: 'b', name: 'Segunda', minAge: 0, maxAge: undefined, sortOrder: 0 }),
      buildCategory({ id: 'a', name: 'Primera', minAge: 0, maxAge: undefined, sortOrder: 1 }),
    ];
    expect(allowedCategoriesForAge(20, categories)).toEqual(['Segunda', 'Primera']);
  });
});

describe('categoryCoversAge', () => {
  it('includes both ends of the range', () => {
    expect(categoryCoversAge({ minAge: 12, maxAge: 13 }, 12)).toBe(true);
    expect(categoryCoversAge({ minAge: 12, maxAge: 13 }, 13)).toBe(true);
    expect(categoryCoversAge({ minAge: 12, maxAge: 13 }, 14)).toBe(false);
  });

  it('has no top when the maximum is absent', () => {
    expect(categoryCoversAge({ minAge: 18, maxAge: undefined }, 90)).toBe(true);
  });
});

describe('categoryOptionsFor', () => {
  const retired = buildCategory({ id: 'cat-old', name: 'Cadete', status: 'inactive' });
  const active = buildCategory({ id: 'cat-u13', name: 'U13' });

  it('offers the active categories', () => {
    expect(categoryOptionsFor([active, retired], '').map(({ name }) => name)).toEqual(['U13']);
  });

  it('also offers the retired one the member already holds, so an edit never drops it', () => {
    expect(categoryOptionsFor([active, retired], 'Cadete').map(({ name }) => name)).toEqual(['U13', 'Cadete']);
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
