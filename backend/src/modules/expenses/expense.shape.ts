import { isRealDate } from './expense.validation.js';
import { EXPENSE_CATEGORIES, type Expense } from './expense.types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWellShaped(value: unknown): value is Expense {
  return (
    isRecord(value) &&
    ['id', 'date', 'description', 'createdBy', 'createdAt'].every((field) => typeof value[field] === 'string') &&
    // The list filters and sorts by comparing these as text, so a malformed date would silently misplace a row.
    isRealDate(value.date as string) &&
    !Number.isNaN(Date.parse(value.createdAt as string)) &&
    Number.isSafeInteger(value.amount) &&
    (value.amount as number) > 0 &&
    EXPENSE_CATEGORIES.includes(value.category as never)
  );
}

/** Checks one expense read from the database before anyone uses it. `source` names where it came from, for the message. */
export function assertExpense(value: unknown, source: string): Expense {
  if (!isWellShaped(value)) throw new Error(`Invalid expenses ${source}: a stored expense has the wrong shape`);
  return value;
}

/** Checks what was read from `expenses.json` (the importer): a parsed-but-wrong shape must never reach the database. */
export function assertExpenses(value: unknown, source: string): Expense[] {
  if (!Array.isArray(value) || !value.every(isWellShaped)) {
    throw new Error(`Invalid expenses ${source}: it must contain a JSON array of expenses`);
  }
  return value;
}
