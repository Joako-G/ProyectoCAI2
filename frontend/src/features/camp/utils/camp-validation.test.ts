import { describe, expect, it } from 'vitest';
import { buildCampSeason } from '../test/fixtures';
import { toFormValues, validateSeasonForm } from './camp-validation';

const values = (overrides: Partial<ReturnType<typeof toFormValues>> = {}) => ({ ...toFormValues(buildCampSeason()), ...overrides });

describe('validateSeasonForm', () => {
  it('turns the typed values into a season', () => {
    expect(validateSeasonForm(values())).toEqual({ errors: {}, season: buildCampSeason() });
  });

  it('asks for both dates and an end after the start', () => {
    expect(validateSeasonForm(values({ startDate: '' })).errors).toEqual({ startDate: 'Elegí la fecha de inicio.' });
    expect(validateSeasonForm(values({ endDate: '' })).errors).toEqual({ endDate: 'Elegí la fecha de fin.' });
    expect(validateSeasonForm(values({ endDate: '2026-12-14' })).errors)
      .toEqual({ endDate: 'La fecha de fin debe ser posterior a la de inicio.' });
  });

  it('asks for whole pesos above zero and never accepts decimals', () => {
    for (const monthPrice of ['', '0', '1500,50']) {
      const result = validateSeasonForm(values({ monthPrice }));
      expect(Object.keys(result.errors)).toEqual(['monthPrice']);
      expect(result.season).toBeUndefined();
    }
  });

  it('keeps the fixed discounts below each price', () => {
    const message = 'El descuento debe ser menor que los dos precios.';
    expect(validateSeasonForm(values({ memberDiscountAmount: '120000' })).errors).toEqual({ memberDiscountAmount: message });
    expect(validateSeasonForm(values({ cashDiscountAmount: '5000', monthPrice: '5000' })).errors.cashDiscountAmount).toBe(message);
  });

  it('keeps the agreement discount between 1 and 100', () => {
    for (const agreementDiscountPercent of ['', '0', '101']) {
      expect(validateSeasonForm(values({ agreementDiscountPercent })).errors)
        .toEqual({ agreementDiscountPercent: 'Ingresá un porcentaje entero entre 1 y 100.' });
    }
  });
});
