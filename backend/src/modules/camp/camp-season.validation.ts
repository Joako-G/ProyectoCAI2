import { ValidationError } from '../../shared/errors.js';
import { isRealDate } from '../expenses/expense.validation.js';
import { NO_DISCOUNT } from './camp-charge.types.js';
import {
  CAMP_DISCOUNT_CONDITIONS,
  CAMP_DISCOUNT_KINDS,
  CAMP_RATE_UNITS,
  type CampDiscountRule,
  type CampRate,
  type CampSeason,
} from './camp-season.types.js';

/** Seven digits: a price per day times a whole season still fits the amount of a charge. */
const MAX_AMOUNT = 9_999_999;
const MAX_NAME_LENGTH = 40;
const MAX_DAYS = 365;
/** A technical bound of both lists, not a club rule. */
const MAX_ENTRIES = 20;

type Errors = Record<string, string>;

const asObject = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const isWhole = (value: unknown, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max;

function oneOf<T extends string>(options: readonly T[], value: unknown, field: string, errors: Errors): T {
  if (!options.includes(value as T)) errors[field] = `Must be one of ${options.join(', ')}`;
  return value as T;
}

/** The entries of one list, each with an id and a name no other entry of the list has. */
function listOf<T>(value: unknown, list: 'rates' | 'discounts', errors: Errors, entryOf: (record: Record<string, unknown>, field: (name: string) => string) => T): Array<{ id: string; name: string } & T> {
  if (!Array.isArray(value) || value.length > MAX_ENTRIES || (list === 'rates' && value.length === 0)) {
    errors[list] = `Must be a list of ${list === 'rates' ? '1' : '0'} to ${MAX_ENTRIES} entries`;
    return [];
  }
  const ids = new Set<string>([NO_DISCOUNT]);
  const names = new Set<string>();
  return value.map((entry, index) => {
    const record = asObject(entry);
    const field = (name: string) => `${list}.${index}.${name}`;
    const id = typeof record.id === 'string' ? record.id : '';
    if (!/^[\w-]{1,50}$/.test(id) || ids.has(id)) errors[field('id')] = 'Must be an id no other entry has';
    ids.add(id);
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    if (name === '' || name.length > MAX_NAME_LENGTH) errors[field('name')] = `Must have 1 to ${MAX_NAME_LENGTH} characters`;
    else if (names.has(name.toLowerCase())) errors[field('name')] = 'Must be a name no other entry has';
    names.add(name.toLowerCase());
    return { id, name, ...entryOf(record, field) };
  });
}

function rateOf(record: Record<string, unknown>, field: (name: string) => string, errors: Errors): Omit<CampRate, 'id' | 'name'> {
  if (!isWhole(record.price, MAX_AMOUNT)) errors[field('price')] = `Must be a positive whole number of at most ${MAX_AMOUNT}`;
  const unit = oneOf(CAMP_RATE_UNITS, record.unit, field('unit'), errors);
  if (unit !== 'days') return { price: record.price as number, unit };
  if (!isWhole(record.days, MAX_DAYS)) errors[field('days')] = `Must be a whole number from 1 to ${MAX_DAYS}`;
  return { price: record.price as number, unit, days: record.days as number };
}

function discountOf(record: Record<string, unknown>, field: (name: string) => string, errors: Errors): Omit<CampDiscountRule, 'id' | 'name'> {
  const kind = oneOf(CAMP_DISCOUNT_KINDS, record.kind, field('kind'), errors);
  const max = kind === 'percent' ? 100 : MAX_AMOUNT;
  if (!isWhole(record.value, max)) errors[field('value')] = `Must be a positive whole number of at most ${max}`;
  return { kind, value: record.value as number, condition: oneOf(CAMP_DISCOUNT_CONDITIONS, record.condition, field('condition'), errors) };
}

/** Validates the body of `PUT /season`, reporting every wrong field at once, and keeps only the known fields. */
export function parseCampSeason(body: unknown): CampSeason {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new ValidationError({ body: 'Must be a JSON object' });
  }
  const record = body as Record<string, unknown>;
  const errors: Errors = {};

  for (const field of ['startDate', 'endDate'] as const) {
    const value = record[field];
    if (typeof value !== 'string' || !isRealDate(value)) errors[field] = 'Must be a date as YYYY-MM-DD';
  }
  if (!errors.startDate && !errors.endDate && (record.endDate as string) <= (record.startDate as string)) {
    errors.endDate = 'Must be after the start date';
  }
  // A discount may be larger than a price: the charge refuses it there, and a price per day would forbid it everywhere.
  const rates = listOf(record.rates, 'rates', errors, (entry, field) => rateOf(entry, field, errors));
  const discounts = listOf(record.discounts, 'discounts', errors, (entry, field) => discountOf(entry, field, errors));

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return { startDate: record.startDate as string, endDate: record.endDate as string, rates, discounts };
}
