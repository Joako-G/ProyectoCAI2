import { describe, expect, it } from 'vitest';
import { parseCampSeason } from '../../src/modules/camp/camp-season.validation.js';
import { ValidationError } from '../../src/shared/errors.js';

const VALID = {
  startDate: '2026-12-14',
  endDate: '2027-02-28',
  weekPrice: 70_000,
  fortnightPrice: 120_000,
  monthPrice: 220_000,
  memberDiscountAmount: 20_000,
  agreementDiscountPercent: 20,
  cashDiscountAmount: 5_000,
};

function fieldsRejected(body: unknown): string[] {
  try {
    parseCampSeason(body);
  } catch (error) {
    if (error instanceof ValidationError) return Object.keys(error.fieldErrors).sort();
    throw error;
  }
  return [];
}

describe('camp season validation', () => {
  it('accepts a complete season and drops unknown fields', () => {
    expect(parseCampSeason({ ...VALID, extra: 'ignored' })).toEqual(VALID);
  });

  it('refuses a body that is not an object', () => {
    expect(fieldsRejected(null)).toEqual(['body']);
    expect(fieldsRejected([])).toEqual(['body']);
  });

  it('reports every missing field at once', () => {
    expect(fieldsRejected({})).toEqual(Object.keys(VALID).sort());
  });

  it.each(['2026-02-30', '14/12/2026', '', 20261214])('refuses %j as a date', (value) => {
    expect(fieldsRejected({ ...VALID, startDate: value })).toEqual(['startDate']);
  });

  it('needs the season to end after it starts', () => {
    expect(fieldsRejected({ ...VALID, endDate: VALID.startDate })).toEqual(['endDate']);
    expect(fieldsRejected({ ...VALID, endDate: '2026-12-13' })).toEqual(['endDate']);
  });

  it.each(['weekPrice', 'fortnightPrice', 'monthPrice', 'memberDiscountAmount', 'cashDiscountAmount'])('needs %s to be a positive whole number of pesos', (field) => {
    for (const value of [0, -1, 1.5, '100', 10_000_000_000]) {
      expect(fieldsRejected({ ...VALID, [field]: value })).toContain(field);
    }
  });

  it.each(['memberDiscountAmount', 'cashDiscountAmount'])('needs %s to be smaller than each price', (field) => {
    expect(fieldsRejected({ ...VALID, [field]: VALID.weekPrice })).toEqual([field]);
    expect(fieldsRejected({ ...VALID, monthPrice: 1_000, [field]: 1_000 })).toContain(field);
    expect(fieldsRejected({ ...VALID, [field]: VALID.weekPrice - 1 })).toEqual([]);
  });

  it('keeps the agreement discount a whole percentage from 1 to 100', () => {
    for (const value of [0, 101, 12.5, '20']) {
      expect(fieldsRejected({ ...VALID, agreementDiscountPercent: value })).toEqual(['agreementDiscountPercent']);
    }
    for (const value of [1, 100]) expect(fieldsRejected({ ...VALID, agreementDiscountPercent: value })).toEqual([]);
  });
});
