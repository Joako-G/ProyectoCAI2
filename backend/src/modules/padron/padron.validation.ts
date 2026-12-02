import { ValidationError } from '../../shared/errors.js';
import { DEFAULT_MIN_MONTHS } from './padron.service.js';
import type { PadronQuery } from './padron.types.js';

const MAX_MONTHS = 1200;
const STATUSES = ['active', 'inactive', 'all'] as const;

// A query value that is missing, repeated or structured reads as undefined.
const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

/**
 * The padron query from untrusted query parameters. The default view is the active members with at least
 * 6 months; `status=all` lifts the status filter, so bajas are listed too.
 */
export function parsePadronQuery(raw: { status?: unknown; minMonths?: unknown; search?: unknown }): PadronQuery {
  const errors: Record<string, string> = {};
  const status = text(raw.status) ?? 'active';
  if (!(STATUSES as readonly string[]).includes(status)) errors.status = 'Status must be active, inactive or all';

  const months = text(raw.minMonths);
  let minMonths = DEFAULT_MIN_MONTHS;
  if (months !== undefined) {
    minMonths = /^\d+$/.test(months) ? Number(months) : Number.NaN;
    if (!Number.isInteger(minMonths) || minMonths > MAX_MONTHS) errors.minMonths = `Minimum months must be a whole number from 0 to ${MAX_MONTHS}`;
  }
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);

  const search = text(raw.search)?.trim();
  return {
    ...(status === 'all' ? {} : { status: status as 'active' | 'inactive' }),
    minMonths,
    ...(search ? { search } : {}),
  };
}
