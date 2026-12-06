import { isRealDate } from '../expenses/expense.validation.js';
import { PAYMENT_METHODS } from '../payments/payment.types.js';
import { INCOME_CONCEPTS } from '../reports/report.types.js';
import type { CashCount } from './cashcount.types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isMoney = (value: unknown) => Number.isSafeInteger(value);

function isRows(value: unknown, key: string, kinds: readonly string[]): boolean {
  return Array.isArray(value) && value.every((row) => isRecord(row) && kinds.includes(row[key] as string) && isMoney(row.total));
}

function isWellShaped(value: unknown): value is CashCount {
  if (!isRecord(value)) return false;
  if (!['id', 'businessDate', 'closedBy', 'closedAt'].every((field) => typeof value[field] === 'string')) return false;
  // A malformed date or instant would silently misplace a close, or fail only when the database stores it.
  if (!isRealDate(value.businessDate as string) || Number.isNaN(Date.parse(value.closedAt as string))) return false;
  if (!isMoney(value.countedCash) || (value.countedCash as number) < 0 || !isMoney(value.variance)) return false;
  if (value.varianceNote !== undefined && typeof value.varianceNote !== 'string') return false;
  const { expected } = value;
  return (
    isRecord(expected) &&
    isMoney(expected.total) &&
    isMoney(expected.cash) &&
    isRows(expected.byMethod, 'method', PAYMENT_METHODS) &&
    isRows(expected.byConcept, 'concept', INCOME_CONCEPTS)
  );
}

/** Checks one close read from the database before anyone uses it. `source` names where it came from, for the message. */
export function assertCashCount(value: unknown, source: string): CashCount {
  if (!isWellShaped(value)) throw new Error(`Invalid cash counts ${source}: a stored close has the wrong shape`);
  return value;
}

/** Checks what was read from `cashcounts.json` (the importer): a parsed-but-wrong shape must never reach the database. */
export function assertCashCounts(value: unknown, source: string): CashCount[] {
  if (!Array.isArray(value) || !value.every(isWellShaped)) {
    throw new Error(`Invalid cash counts ${source}: it must contain a JSON array of cash counts`);
  }
  return value;
}
