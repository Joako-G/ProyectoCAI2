import { describe, expect, it } from 'vitest';
import { buildCampSeason, DAILY_RATE } from '../test/fixtures';
import { discountWarning, newDiscount, newRate, toFormValues, validateSeasonForm, type SeasonFormValues } from './camp-validation';

const stored = buildCampSeason({ rates: [...buildCampSeason().rates, DAILY_RATE] });
const values = (overrides: Partial<SeasonFormValues> = {}): SeasonFormValues => ({ ...toFormValues(stored), ...overrides });
const withRate = (change: object, index = 0) => values({ rates: values().rates.map((rate, position) => (position === index ? { ...rate, ...change } : rate)) });
const withDiscount = (change: object, index = 0) => values({ discounts: values().discounts.map((rule, position) => (position === index ? { ...rule, ...change } : rule)) });

describe('validateSeasonForm', () => {
  it('turns the typed values into a season', () => {
    expect(validateSeasonForm(values())).toEqual({ errors: {}, season: stored });
    expect(validateSeasonForm(values({ discounts: [] })).season?.discounts).toEqual([]);
  });

  it('asks for both dates and an end after the start', () => {
    expect(validateSeasonForm(values({ startDate: '' })).errors).toEqual({ startDate: 'Elija la fecha de inicio.' });
    expect(validateSeasonForm(values({ endDate: '' })).errors).toEqual({ endDate: 'Elija la fecha de fin.' });
    expect(validateSeasonForm(values({ endDate: '2026-12-14' })).errors).toEqual({ endDate: 'La fecha de fin debe ser posterior a la de inicio.' });
  });

  it.each(['', '0', '1500,50', '10000000'])('refuses "%s" as a price', (price) => {
    const result = validateSeasonForm(withRate({ price }));
    expect(Object.keys(result.errors)).toEqual(['rates.0.price']);
    expect(result.season).toBeUndefined();
  });

  it('needs the days only of a price by days', () => {
    expect(Object.keys(validateSeasonForm(withRate({ days: '' })).errors)).toEqual(['rates.0.days']);
    expect(Object.keys(validateSeasonForm(withRate({ days: '366' })).errors)).toEqual(['rates.0.days']);
    expect(validateSeasonForm(withRate({ days: '', unit: 'daily' })).season?.rates[0]).toEqual({ id: 'week', name: 'Semana', price: 70000, unit: 'daily' });
  });

  it('needs a name no other entry of the list has', () => {
    expect(validateSeasonForm(withRate({ name: ' ' })).errors).toEqual({ 'rates.0.name': 'Ingrese un nombre.' });
    expect(validateSeasonForm(withRate({ name: 'semana ' }, 1)).errors).toEqual({ 'rates.1.name': 'Ya hay otro con ese nombre.' });
    expect(validateSeasonForm(withDiscount({ name: 'SOCIO' }, 2)).errors).toEqual({ 'discounts.2.name': 'Ya hay otro con ese nombre.' });
  });

  it('takes a percentage from 1 to 100 and a larger amount in pesos', () => {
    expect(validateSeasonForm(withDiscount({ value: '101' }, 1)).errors).toEqual({ 'discounts.1.value': 'Ingrese un porcentaje entero de 1 a 100.' });
    expect(validateSeasonForm(withDiscount({ value: '101', kind: 'amount' }, 1)).errors).toEqual({});
    expect(Object.keys(validateSeasonForm(withDiscount({ value: '0' })).errors)).toEqual(['discounts.0.value']);
  });

  it('starts a new price and a new discount empty, each with an id of its own', () => {
    const [first, second] = [newRate(), newRate()];
    expect(first).toMatchObject({ name: '', price: '', unit: 'daily' });
    expect(first.id).not.toBe(second.id);
    expect(newDiscount()).toMatchObject({ name: '', value: '', kind: 'amount', condition: 'none' });
  });
});

describe('discountWarning', () => {
  it('names the prices a discount would leave with nothing to charge', () => {
    const { rates, discounts } = values();
    expect(discountWarning(discounts[0]!, rates)).toBe('No se puede usar en: Por día (un solo día).');
    expect(discountWarning({ ...discounts[0]!, value: '70000' }, rates)).toBe('No se puede usar en: Semana, Por día (un solo día).');
    expect(discountWarning(discounts[1]!, rates)).toBeUndefined();
    expect(discountWarning({ ...discounts[1]!, value: '100' }, rates)).toBe('Con el 100 % no queda importe para cobrar.');
    expect(discountWarning({ ...discounts[0]!, value: '' }, rates)).toBeUndefined();
  });
});
