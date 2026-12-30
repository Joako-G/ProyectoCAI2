import { describe, expect, it } from 'vitest';
import { buildCategory, retiredClubCategories } from '../../categories/test/fixtures';
import { CATEGORY_CHANGED_MESSAGE, categoryCoversAge, categoryOptionsFor, isBelowMinimumAge, localizeCategoryErrors, settleCategories } from './member-category';
import { ageFromBirthDate } from './member-validation';

describe('settleCategories', () => {
  const settle = (age: number | undefined, categories = retiredClubCategories, chosen = {}, held = {}) =>
    settleCategories(['disc-1'], chosen, { age, categories, held })['disc-1'];

  it.each([
    [1, undefined],
    [2, 'Infantil'],
    [12, 'Infantil'],
    [13, 'Cadete'],
    [17, 'Cadete'],
    [18, 'Mayor'],
  ])('gives age %i the category that covers it: %s', (age, expected) => {
    expect(settle(age)).toBe(expected);
  });

  it('gives none in an age the discipline leaves uncovered, while it has none loaded, or while the age is unknown', () => {
    expect(settle(30, [buildCategory()])).toBeUndefined();
    expect(settle(20, [])).toBeUndefined();
    expect(settle(undefined)).toBeUndefined();
  });

  it('leaves out a retired category and the ones of no discipline or of another one, however well the age fits', () => {
    expect(settle(13, [buildCategory({ status: 'inactive' })])).toBeUndefined();
    expect(settle(13, [buildCategory({ disciplineId: undefined })])).toBeUndefined();
    expect(settle(13, [buildCategory({ disciplineId: 'disc-2' })])).toBeUndefined();
  });

  it('settles each discipline with its own categories', () => {
    const categories = [buildCategory(), buildCategory({ id: 'v', disciplineId: 'disc-2', name: 'Sub 14', maxAge: 14 })];
    expect(settleCategories(['disc-1', 'disc-2'], {}, { age: 13, categories, held: {} })).toEqual({ 'disc-1': 'U13', 'disc-2': 'Sub 14' });
    expect(settleCategories(['disc-2'], { 'disc-1': 'U13' }, { age: 14, categories, held: {} })).toEqual({ 'disc-2': 'Sub 14' });
  });

  it('keeps what was chosen by hand until an age says otherwise', () => {
    expect(settle(undefined, retiredClubCategories, { 'disc-1': 'Cadete' })).toBe('Cadete');
    expect(settle(20, retiredClubCategories, { 'disc-1': 'Cadete' })).toBe('Mayor');
  });

  it('keeps the retired category a member holds while its range covers them, and one the discipline no longer has', () => {
    const categories = [buildCategory({ status: 'inactive' }), buildCategory({ id: 'n', name: 'Sub 13' })];
    const held = { 'disc-1': 'U13' };
    expect(settle(13, categories, held, held)).toBe('U13');
    expect(settle(13, categories, held)).toBe('Sub 13');
    expect(settle(13, categories, { 'disc-1': 'Becados' }, { 'disc-1': 'Becados' })).toBe('Becados');
  });

  it('returns to the category held when the discipline is unticked and ticked again', () => {
    expect(settle(13, [buildCategory({ status: 'inactive' }), buildCategory({ id: 'n', name: 'Sub 13' })], {}, { 'disc-1': 'U13' })).toBe('U13');
  });
});

describe('localizeCategoryErrors', () => {
  it('puts the category errors in Spanish and leaves the others alone', () => {
    expect(localizeCategoryErrors({ dni: 'x', 'disciplineCategories.disc-1': 'Unknown category: U13' }))
      .toEqual({ dni: 'x', 'disciplineCategories.disc-1': CATEGORY_CHANGED_MESSAGE });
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
    expect(categoryOptionsFor([active, retired], undefined).map(({ name }) => name)).toEqual(['U13']);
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
