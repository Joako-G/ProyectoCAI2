import { describe, expect, it } from 'vitest';
import { DEFAULT_CAMP_SEASON } from '../../src/modules/camp/camp-season.types.js';
import { parseCampSeason } from '../../src/modules/camp/camp-season.validation.js';
import { ValidationError } from '../../src/shared/errors.js';

const VALID = DEFAULT_CAMP_SEASON;
const DAY = { id: 'day-1', name: 'Día suelto', price: 15_000, unit: 'daily' };

function fieldsRejected(body: unknown): string[] {
  try {
    parseCampSeason(body);
  } catch (error) {
    if (error instanceof ValidationError) return Object.keys(error.fieldErrors).sort();
    throw error;
  }
  return [];
}

const withRate = (override: Record<string, unknown>) => ({ ...VALID, rates: [{ ...VALID.rates[0], ...override }, ...VALID.rates.slice(1)] });
const withDiscount = (override: Record<string, unknown>) => ({ ...VALID, discounts: [{ ...VALID.discounts[0], ...override }, ...VALID.discounts.slice(1)] });

describe('camp season validation', () => {
  it('accepts a complete season, trims the names and drops unknown fields', () => {
    expect(parseCampSeason({ ...VALID, extra: 'ignored', rates: [{ ...DAY, name: ' Día suelto ', days: 4, extra: 1 }] })).toEqual({ ...VALID, rates: [DAY] });
  });

  it('refuses a body that is not an object, and reports every missing field at once', () => {
    expect(fieldsRejected(null)).toEqual(['body']);
    expect(fieldsRejected([])).toEqual(['body']);
    expect(fieldsRejected({})).toEqual(['discounts', 'endDate', 'rates', 'startDate']);
  });

  it.each(['2026-02-30', '14/12/2026', '', 20261214])('refuses %j as a date', (value) => {
    expect(fieldsRejected({ ...VALID, startDate: value })).toEqual(['startDate']);
  });

  it('needs the season to end after it starts', () => {
    expect(fieldsRejected({ ...VALID, endDate: VALID.startDate })).toEqual(['endDate']);
    expect(fieldsRejected({ ...VALID, endDate: '2026-12-13' })).toEqual(['endDate']);
  });

  it('needs at least one price and at most twenty, and lets the discounts be none', () => {
    const many = Array.from({ length: 21 }, (_, index) => ({ ...DAY, id: `day-${index}`, name: `Día ${index}` }));
    expect(fieldsRejected({ ...VALID, rates: [] })).toEqual(['rates']);
    expect(fieldsRejected({ ...VALID, rates: many })).toEqual(['rates']);
    expect(fieldsRejected({ ...VALID, rates: many.slice(1), discounts: [] })).toEqual([]);
  });

  it.each([
    ['name', ' '],
    ['name', 'x'.repeat(41)],
    ['price', 0],
    ['price', 1.5],
    ['price', '100'],
    ['price', 10_000_000],
    ['unit', 'year'],
    ['days', 0],
    ['days', 366],
    ['days', undefined],
    ['id', 'with spaces'],
  ])('refuses a price with the %s %j', (field, value) => {
    expect(fieldsRejected(withRate({ [field]: value }))).toEqual([`rates.0.${field}`]);
  });

  it.each([
    ['name', ''],
    ['value', 0],
    ['value', 10_000_000],
    ['kind', 'gift'],
    ['condition', 'friend'],
    ['id', 'none'],
  ])('refuses a discount with the %s %j', (field, value) => {
    expect(fieldsRejected(withDiscount({ [field]: value }))).toEqual([`discounts.0.${field}`]);
  });

  it('keeps a percentage whole and from 1 to 100', () => {
    for (const value of [0, 101, 12.5, '20']) expect(fieldsRejected(withDiscount({ kind: 'percent', value }))).toEqual(['discounts.0.value']);
    for (const value of [1, 100]) expect(fieldsRejected(withDiscount({ kind: 'percent', value }))).toEqual([]);
  });

  it('refuses a repeated name or id, whatever the case', () => {
    expect(fieldsRejected(withRate({ name: 'QUINCENA' }))).toEqual(['rates.1.name']);
    expect(fieldsRejected(withRate({ id: 'fortnight' }))).toEqual(['rates.1.id']);
    expect(fieldsRejected(withDiscount({ name: 'pago en efectivo' }))).toEqual(['discounts.2.name']);
  });
});
