import { describe, expect, it } from 'vitest';
import { buildCategory } from '../test/fixtures';
import { categoryToFormValues, emptyCategoryForm, MAX_AGE, MAX_NAME_LENGTH, validateCategoryForm as validate, type CategoryFormValues } from './category-validation';

const validateCategoryForm = (values: CategoryFormValues, others: Parameters<typeof validate>[1] = []) => validate(values, others);
const valid = { disciplineId: 'disc-1', name: 'U13', minAge: '12', maxAge: '13', sortOrder: '0' };

describe('validateCategoryForm', () => {
  it('accepts a name with a range and trims the name', () => {
    const { errors, input } = validateCategoryForm({ ...valid, name: '  U13  ' });
    expect(errors).toEqual({});
    expect(input).toEqual({ disciplineId: 'disc-1', name: 'U13', minAge: 12, maxAge: 13, sortOrder: 0 });
  });

  it('reads an empty maximum as open-ended, not as zero', () => {
    expect(validateCategoryForm({ ...valid, minAge: '18', maxAge: '' }).input).toEqual({ disciplineId: 'disc-1', name: 'U13', minAge: 18, maxAge: null, sortOrder: 0 });
  });

  it('accepts a minimum of zero, for a category that starts at birth', () => {
    expect(validateCategoryForm({ ...valid, minAge: '0' }).errors).toEqual({});
  });

  it('collects every field error at once', () => {
    const { errors, input } = validateCategoryForm({ disciplineId: '', name: ' ', minAge: 'doce', maxAge: 'trece', sortOrder: '' });
    expect(Object.keys(errors).sort()).toEqual(['disciplineId', 'maxAge', 'minAge', 'name', 'sortOrder']);
    expect(input).toBeUndefined();
  });

  it('rejects a name longer than the backend accepts', () => {
    const { errors } = validateCategoryForm({ ...valid, name: 'x'.repeat(MAX_NAME_LENGTH + 1) });
    expect(errors.name).toContain(String(MAX_NAME_LENGTH));
  });

  it('rejects an age past the cap and a decimal age', () => {
    expect(validateCategoryForm({ ...valid, minAge: String(MAX_AGE + 1) }).errors.minAge).toBeDefined();
    expect(validateCategoryForm({ ...valid, minAge: '12.5' }).errors.minAge).toBeDefined();
  });

  it('rejects a maximum below the minimum, naming the range and not the field alone', () => {
    const { errors } = validateCategoryForm({ ...valid, minAge: '13', maxAge: '5' });
    expect(errors.maxAge).toBe('La edad máxima no puede ser menor que la mínima.');
  });

  it('does not invent a range error while a number is still unreadable', () => {
    expect(validateCategoryForm({ ...valid, minAge: '', maxAge: '5' }).errors.maxAge).toBeUndefined();
  });

  it('accepts a range whose ends are equal, as a one-year category', () => {
    expect(validateCategoryForm({ ...valid, minAge: '13', maxAge: '13' }).errors).toEqual({});
  });
});

describe('validateCategoryForm against the other categories', () => {
  const fourToSix = buildCategory({ name: 'U6', minAge: 4, maxAge: 6 });
  const sixToNine = { ...valid, name: 'U9', minAge: '6', maxAge: '9' };

  it('refuses an age another category of the discipline has, naming it', () => {
    expect(validateCategoryForm(sixToNine, [fourToSix]).errors).toEqual({ minAge: 'Estas edades se repiten con U6 (de 4 a 6 años), de la misma disciplina.' });
    expect(validateCategoryForm({ ...sixToNine, minAge: '7' }, [fourToSix]).errors).toEqual({});
    expect(validateCategoryForm({ ...sixToNine, minAge: '2', maxAge: '' }, [fourToSix]).errors.minAge).toBeDefined();
  });

  it('compares only with the active categories of the same discipline', () => {
    for (const other of [{ disciplineId: 'disc-2' }, { disciplineId: undefined }, { status: 'inactive' as const }]) {
      expect(validateCategoryForm(sixToNine, [{ ...fourToSix, ...other }]).errors).toEqual({});
    }
    expect(validate(sixToNine, [fourToSix], 'inactive').errors).toEqual({});
  });

  it('refuses a name the discipline already uses, a retired one included, and accepts it in another discipline', () => {
    const taken = buildCategory({ name: 'Pre Míni', minAge: 30, maxAge: 31, status: 'inactive' });
    expect(validateCategoryForm({ ...valid, name: 'pre mini' }, [taken]).errors.name).toBe('Esa disciplina ya tiene una categoría con ese nombre.');
    expect(validateCategoryForm({ ...valid, name: 'pre mini' }, [{ ...taken, disciplineId: 'disc-2' }]).errors).toEqual({});
  });
});

describe('form values', () => {
  it('starts empty with the order it is given', () => {
    expect(emptyCategoryForm(3)).toEqual({ disciplineId: '', name: '', minAge: '', maxAge: '', sortOrder: '3' });
  });

  it('round-trips a stored category, open-ended included', () => {
    expect(categoryToFormValues(buildCategory())).toEqual({ disciplineId: 'disc-1', name: 'U13', minAge: '12', maxAge: '13', sortOrder: '0' });
    expect(categoryToFormValues(buildCategory({ maxAge: undefined })).maxAge).toBe('');
  });
});
