import { describe, expect, it } from 'vitest';
import type { CategoryRef } from '../../src/modules/members/category-lookup.js';
import { assertCategoriesAssignable } from '../../src/modules/members/member.validation.js';
import { ValidationError } from '../../src/shared/errors.js';
import { BASKET, inDiscipline, retiredClubCategories, VOLLEY } from './helpers.js';

const federation: CategoryRef[] = inDiscipline(BASKET, [
  { name: 'U13', status: 'active', minAge: 12, maxAge: 13 },
  { name: 'U15', status: 'active', minAge: 14, maxAge: 15 },
  { name: 'Cadete', status: 'inactive', minAge: 13, maxAge: 17 },
]);
const retiredRule = inDiscipline(BASKET, retiredClubCategories);

function categoryErrorOf(run: () => void): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return (error as ValidationError).fieldErrors[`disciplineCategories.${BASKET}`]!;
  }
  throw new Error('expected the category to be rejected');
}

describe('assertCategoriesAssignable', () => {
  it('accepts a category whose range covers the age', () => {
    expect(() => assertCategoriesAssignable({ [BASKET]: 'U13' }, federation, 12)).not.toThrow();
    expect(() => assertCategoriesAssignable({ [BASKET]: 'U13' }, federation, 13)).not.toThrow();
  });

  it('rejects a category the club does not have, and says which ones fit the age', () => {
    const message = categoryErrorOf(() => assertCategoriesAssignable({ [BASKET]: 'U17' }, federation, 14));
    expect(message).toContain('Unknown category: U17');
    expect(message).toContain('U15');
  });

  it('points at Configuración while the discipline has no categories at all', () => {
    expect(categoryErrorOf(() => assertCategoriesAssignable({ [BASKET]: 'U13' }, [], 12))).toContain('no categories yet');
  });

  it('rejects newly assigning a category the secretary retired', () => {
    expect(categoryErrorOf(() => assertCategoriesAssignable({ [BASKET]: 'Cadete' }, federation, 15)))
      .toContain('Inactive categories cannot be newly assigned');
  });

  it('lets a member keep the retired category they already hold', () => {
    expect(() => assertCategoriesAssignable({ [BASKET]: 'Cadete' }, federation, 15, { [BASKET]: 'Cadete' })).not.toThrow();
  });

  it('lets a member keep a category the secretary removed from the table altogether', () => {
    // Editing a phone number must never force a recategorisation, so an absent name is kept, not rejected.
    expect(() => assertCategoriesAssignable({ [BASKET]: 'Mini' }, federation, 9, { [BASKET]: 'Mini' })).not.toThrow();
  });

  it('still rejects an age the stored category does not cover, so a birth date fix cannot hide a mismatch', () => {
    expect(categoryErrorOf(() => assertCategoriesAssignable({ [BASKET]: 'U13' }, federation, 20, { [BASKET]: 'U13' })))
      .toBe('Category U13 does not match the age of 20 years');
  });

  it('holds each category to its own discipline, and reports every one that is wrong', () => {
    const both = [...federation, ...inDiscipline(VOLLEY, [{ name: 'Sub 14', status: 'active', minAge: 12, maxAge: 14 }])];
    expect(() => assertCategoriesAssignable({ [BASKET]: 'U13', [VOLLEY]: 'Sub 14' }, both, 12)).not.toThrow();
    try {
      assertCategoriesAssignable({ [BASKET]: 'Sub 14', [VOLLEY]: 'U13' }, both, 12);
      expect.unreachable();
    } catch (error) {
      expect(Object.keys((error as ValidationError).fieldErrors)).toEqual([`disciplineCategories.${BASKET}`, `disciplineCategories.${VOLLEY}`]);
    }
  });

  it('never offers a category that has no discipline', () => {
    const legacy: CategoryRef[] = [...federation, { name: 'Becados', status: 'active', minAge: 5, maxAge: 90 }];
    expect(categoryErrorOf(() => assertCategoriesAssignable({ [BASKET]: 'Becados' }, legacy, 12))).toContain('Unknown category');
    expect(() => assertCategoriesAssignable({ [BASKET]: 'Becados' }, legacy, 12, { [BASKET]: 'Becados' })).not.toThrow();
  });

  it('accepts a member with no category in a discipline', () => {
    expect(() => assertCategoriesAssignable({}, federation, 12)).not.toThrow();
  });

  it('skips the age check when the birth date is unknown', () => {
    expect(() => assertCategoriesAssignable({ [BASKET]: 'U13' }, federation)).not.toThrow();
    expect(() => assertCategoriesAssignable({ [BASKET]: 'U15' }, federation)).not.toThrow();
  });

  it('still rejects an unknown category when the birth date is unknown', () => {
    expect(categoryErrorOf(() => assertCategoriesAssignable({ [BASKET]: 'Nada' }, federation))).toContain('Unknown category');
  });

  describe('reproduces the club\'s retired rule from rows', () => {
    it('accepts Infantil at 12 and rejects Cadete at 12', () => {
      expect(() => assertCategoriesAssignable({ [BASKET]: 'Infantil' }, retiredRule, 12)).not.toThrow();
      expect(categoryErrorOf(() => assertCategoriesAssignable({ [BASKET]: 'Cadete' }, retiredRule, 12)))
        .toBe('Category Cadete does not match the age of 12 years');
    });

    it('accepts both Mayor and Vitalicia at 65, as the overlapping ranges intend', () => {
      expect(() => assertCategoriesAssignable({ [BASKET]: 'Mayor' }, retiredRule, 65)).not.toThrow();
      expect(() => assertCategoriesAssignable({ [BASKET]: 'Vitalicia' }, retiredRule, 65)).not.toThrow();
    });

    it('rejects Vitalicia at 18 and Infantil at 70', () => {
      expect(categoryErrorOf(() => assertCategoriesAssignable({ [BASKET]: 'Vitalicia' }, retiredRule, 18))).toContain('does not match');
      expect(categoryErrorOf(() => assertCategoriesAssignable({ [BASKET]: 'Infantil' }, retiredRule, 70))).toContain('does not match');
    });
  });
});
