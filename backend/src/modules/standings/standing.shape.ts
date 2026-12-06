import type { AccountStanding } from '../payments/payment.types.js';
import type { StandingChange, StandingsData, StoredStanding } from './standing.types.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const STANDINGS: readonly unknown[] = ['up_to_date', 'debtor', 'deregistered'] satisfies AccountStanding[];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isDate = (value: unknown): value is string => typeof value === 'string' && DATE_PATTERN.test(value);
// An instant must be one the database can store as `timestamptz`.
const isInstant = (value: unknown): value is string => typeof value === 'string' && value !== '' && !Number.isNaN(Date.parse(value));

function isStoredStanding(value: unknown): value is StoredStanding {
  if (!isRecord(value)) return false;
  return STANDINGS.includes(value.standing) && isDate(value.since) && Number.isInteger(value.dueMonths) && (value.dueMonths as number) >= 0 && (value.lastPaymentOn === null || isDate(value.lastPaymentOn));
}

function isChange(value: unknown): value is StandingChange {
  if (!isRecord(value)) return false;
  return (
    typeof value.memberId === 'string' && value.memberId !== '' &&
    (value.from === null || STANDINGS.includes(value.from)) &&
    STANDINGS.includes(value.to) &&
    isDate(value.on) &&
    isInstant(value.recordedAt)
  );
}

/**
 * Checks the standings read from `standings.json` or from the database before anyone uses them: a parsed-but-wrong shape
 * must never reach a write. `source` names where it came from, for the message.
 */
export function assertStandings(value: unknown, source: string): StandingsData {
  const wellShaped =
    isRecord(value) &&
    (value.evaluatedAt === null || isInstant(value.evaluatedAt)) &&
    isRecord(value.members) && Object.values(value.members).every(isStoredStanding) &&
    Array.isArray(value.history) && value.history.every(isChange);
  if (!wellShaped) throw new Error(`Invalid standings ${source}: it must hold the last run, the members' standings and the history`);
  return value as unknown as StandingsData;
}
