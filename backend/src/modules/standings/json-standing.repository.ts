import { createJsonStore } from '../../database/json-store.js';
import type { AccountStanding } from '../payments/payment.types.js';
import type { StandingRepository } from './standing.repository.js';
import type { StandingChange, StandingsData, StoredStanding } from './standing.types.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const STANDINGS: readonly unknown[] = ['up_to_date', 'debtor', 'deregistered'] satisfies AccountStanding[];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isDate = (value: unknown): value is string => typeof value === 'string' && DATE_PATTERN.test(value);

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
    typeof value.recordedAt === 'string'
  );
}

const EMPTY: StandingsData = { evaluatedAt: null, members: {}, history: [] };

export function createJsonStandingRepository(filePath: string): StandingRepository {
  const store = createJsonStore<StandingsData>(filePath, EMPTY);

  // A parsed-but-wrong shape must never reach a mutation: writing back would destroy the file.
  function assertData(value: unknown): StandingsData {
    const wellShaped =
      isRecord(value) &&
      (value.evaluatedAt === null || typeof value.evaluatedAt === 'string') &&
      isRecord(value.members) && Object.values(value.members).every(isStoredStanding) &&
      Array.isArray(value.history) && value.history.every(isChange);
    if (!wellShaped) throw new Error(`Invalid standings file ${filePath}: it must hold the last run, the members' standings and the history`);
    return value as unknown as StandingsData;
  }

  return {
    read: async () => assertData(await store.read()),
    apply: (compute) => store.update((current) => compute(assertData(current))),
  };
}
