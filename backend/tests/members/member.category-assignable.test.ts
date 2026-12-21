import { describe, expect, it } from 'vitest';
import type { CategoryRef } from '../../src/modules/members/category-lookup.js';
import { assertCategoryAssignable } from '../../src/modules/members/member.validation.js';
import { ValidationError } from '../../src/shared/errors.js';
import { retiredClubCategories } from './helpers.js';

const federation: CategoryRef[] = [
  { name: 'U13', status: 'active', minAge: 12, maxAge: 13 },
  { name: 'U15', status: 'active', minAge: 14, maxAge: 15 },
  { name: 'Cadete', status: 'inactive', minAge: 13, maxAge: 17 },
];

function categoryErrorOf(run: () => void): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return (error as ValidationError).fieldErrors.category!;
  }
  throw new Error('expected the category to be rejected');
}

describe('assertCategoryAssignable', () => {
  it('accepts a category whose range covers the age', () => {
    expect(() => assertCategoryAssignable('U13', federation, 12)).not.toThrow();
    expect(() => assertCategoryAssignable('U13', federation, 13)).not.toThrow();
  });

  it('rejects a category the club does not have, and says which ones fit the age', () => {
    const message = categoryErrorOf(() => assertCategoryAssignable('U17', federation, 14));
    expect(message).toContain('Unknown category: U17');
    expect(message).toContain('U15');
  });

  it('points at Configuración while the club has no categories at all', () => {
    expect(categoryErrorOf(() => assertCategoryAssignable('U13', [], 12))).toContain('no categories yet');
  });

  it('rejects newly assigning a category the secretary retired', () => {
    expect(categoryErrorOf(() => assertCategoryAssignable('Cadete', federation, 15)))
      .toContain('Inactive categories cannot be newly assigned');
  });

  it('lets a member keep the retired category they already hold', () => {
    expect(() => assertCategoryAssignable('Cadete', federation, 15, 'Cadete')).not.toThrow();
  });

  it('lets a member keep a category the secretary removed from the table altogether', () => {
    // Editing a phone number must never force a recategorisation, so an absent name is kept, not rejected.
    expect(() => assertCategoryAssignable('Mini', federation, 9, 'Mini')).not.toThrow();
  });

  it('still rejects an age the stored category does not cover, so a birth date fix cannot hide a mismatch', () => {
    expect(categoryErrorOf(() => assertCategoryAssignable('U13', federation, 20, 'U13')))
      .toBe('Category U13 does not match the age of 20 years');
  });

  it('skips the age check when the birth date is unknown', () => {
    expect(() => assertCategoryAssignable('U13', federation)).not.toThrow();
    expect(() => assertCategoryAssignable('U15', federation)).not.toThrow();
  });

  it('still rejects an unknown category when the birth date is unknown', () => {
    expect(categoryErrorOf(() => assertCategoryAssignable('Nada', federation))).toContain('Unknown category');
  });

  describe('reproduces the club\'s retired rule from rows', () => {
    it('accepts Infantil at 12 and rejects Cadete at 12', () => {
      expect(() => assertCategoryAssignable('Infantil', retiredClubCategories, 12)).not.toThrow();
      expect(categoryErrorOf(() => assertCategoryAssignable('Cadete', retiredClubCategories, 12)))
        .toBe('Category Cadete does not match the age of 12 years');
    });

    it('accepts both Mayor and Vitalicia at 65, as the overlapping ranges intend', () => {
      expect(() => assertCategoryAssignable('Mayor', retiredClubCategories, 65)).not.toThrow();
      expect(() => assertCategoryAssignable('Vitalicia', retiredClubCategories, 65)).not.toThrow();
    });

    it('rejects Vitalicia at 18 and Infantil at 70', () => {
      expect(categoryErrorOf(() => assertCategoryAssignable('Vitalicia', retiredClubCategories, 18))).toContain('does not match');
      expect(categoryErrorOf(() => assertCategoryAssignable('Infantil', retiredClubCategories, 70))).toContain('does not match');
    });
  });
});
