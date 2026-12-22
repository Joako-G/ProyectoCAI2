import { describe, expect, it } from 'vitest';
import { buildCategory } from '../test/fixtures';
import { nextSortOrder, rangeLabel } from './category-labels';

describe('rangeLabel', () => {
  it('reads as a range when the category has a top', () => {
    expect(rangeLabel({ minAge: 12, maxAge: 13 })).toBe('de 12 a 13 años');
  });

  it('reads as open-ended when it has none', () => {
    expect(rangeLabel({ minAge: 18, maxAge: undefined })).toBe('desde 18 años');
  });

  it('reads as a single age when both ends match, instead of "de 13 a 13 años"', () => {
    expect(rangeLabel({ minAge: 13, maxAge: 13 })).toBe('13 años');
  });
});

describe('nextSortOrder', () => {
  it('starts at zero when the club has no categories yet', () => {
    expect(nextSortOrder([])).toBe(0);
  });

  it('lands after the last one, so a new category goes to the end of the list', () => {
    const categories = [buildCategory({ sortOrder: 0 }), buildCategory({ id: 'cat-2', sortOrder: 7 })];
    expect(nextSortOrder(categories)).toBe(8);
  });

  it('counts a retired category too, so reactivating one never collides', () => {
    expect(nextSortOrder([buildCategory({ sortOrder: 4, status: 'inactive' })])).toBe(5);
  });
});
