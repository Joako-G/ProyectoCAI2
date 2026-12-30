import { describe, expect, it } from 'vitest';
import { MIN_MEMBER_AGE } from '../../src/modules/members/member.age-category.js';
import {
  MAX_CATEGORY_AGE,
  MAX_CATEGORY_NAME_LENGTH,
  validateAgeCategoryInput,
} from '../../src/modules/members/age-category.validation.js';
import { ValidationError } from '../../src/shared/errors.js';

const valid = { disciplineId: 'disc-basket', name: 'U13', minAge: 12, maxAge: 13, sortOrder: 1 };

function fieldErrorsOf(input: unknown): Record<string, string> {
  try {
    validateAgeCategoryInput(input);
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return (error as ValidationError).fieldErrors;
  }
  throw new Error('expected the input to be rejected');
}

describe('age category validation', () => {
  it('accepts the secretary\'s U13 example: 12 to 13 years old', () => {
    expect(validateAgeCategoryInput(valid)).toEqual(valid);
  });

  it('trims the name and keeps its case and accents', () => {
    expect(validateAgeCategoryInput({ ...valid, name: '  Pre Mini  ' }).name).toBe('Pre Mini');
  });

  it('accepts a category with no upper bound and leaves maxAge absent', () => {
    const category = validateAgeCategoryInput({ disciplineId: 'disc-basket', name: 'Mayor', minAge: 18, sortOrder: 4 });
    expect(category).toEqual({ disciplineId: 'disc-basket', name: 'Mayor', minAge: 18, sortOrder: 4 });
    expect('maxAge' in category).toBe(false);
  });

  it('treats a null maxAge as no upper bound, as a cleared form field sends it', () => {
    expect('maxAge' in validateAgeCategoryInput({ ...valid, maxAge: null })).toBe(false);
  });

  it('accepts a single-year category', () => {
    expect(validateAgeCategoryInput({ ...valid, minAge: 13, maxAge: 13 }).maxAge).toBe(13);
  });

  it('rejects a category with no discipline', () => {
    expect(fieldErrorsOf({ ...valid, disciplineId: ' ' })).toEqual({ disciplineId: 'Discipline is required' });
    const { disciplineId: _none, ...without } = valid;
    expect(fieldErrorsOf(without)).toHaveProperty('disciplineId');
  });

  it('rejects a missing name', () => {
    expect(fieldErrorsOf({ ...valid, name: '   ' })).toHaveProperty('name');
  });

  it('rejects a name over the length cap', () => {
    expect(fieldErrorsOf({ ...valid, name: 'x'.repeat(MAX_CATEGORY_NAME_LENGTH + 1) })).toHaveProperty('name');
  });

  it('rejects a maxAge below the minAge', () => {
    expect(fieldErrorsOf({ ...valid, minAge: 13, maxAge: 12 })).toHaveProperty('maxAge');
  });

  it('rejects an age below the minimum the club accepts', () => {
    expect(fieldErrorsOf({ ...valid, minAge: MIN_MEMBER_AGE - 1, maxAge: 13 })).toHaveProperty('minAge');
  });

  it('rejects an age over the cap', () => {
    expect(fieldErrorsOf({ ...valid, maxAge: MAX_CATEGORY_AGE + 1 })).toHaveProperty('maxAge');
  });

  it('rejects ages that are not whole numbers', () => {
    expect(fieldErrorsOf({ ...valid, minAge: 12.5 })).toHaveProperty('minAge');
    expect(fieldErrorsOf({ ...valid, minAge: '12' })).toHaveProperty('minAge');
  });

  it('rejects a negative sort order', () => {
    expect(fieldErrorsOf({ ...valid, sortOrder: -1 })).toHaveProperty('sortOrder');
  });

  it('defaults a missing sort order to zero so the secretary need not supply one', () => {
    expect(validateAgeCategoryInput({ disciplineId: 'disc-basket', name: 'U15', minAge: 14, maxAge: 15 }).sortOrder).toBe(0);
  });

  it('reports every bad field at once, not just the first', () => {
    expect(Object.keys(fieldErrorsOf({ name: '', minAge: -5, maxAge: 'x', sortOrder: 1.5 })).sort())
      .toEqual(['disciplineId', 'maxAge', 'minAge', 'name', 'sortOrder']);
  });

  it('rejects a body that is not an object', () => {
    expect(fieldErrorsOf(null)).toHaveProperty('name');
  });
});
