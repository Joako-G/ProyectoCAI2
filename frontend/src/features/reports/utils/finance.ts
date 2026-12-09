import type { Expense, ExpenseCategory } from '../../expenses/types/expense';
import type { DebtNotice } from '../../notices/types/notice';
import type { PaymentMethod } from '../../payments/types/payment';
import type { IncomeConcept, RevenueReport } from '../types/report';

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

export interface RevenueTotals {
  total: number;
  byConcept: Array<{ concept: IncomeConcept; total: number }>;
  byMethod: Array<{ method: PaymentMethod; total: number }>;
  annulled: { count: number; total: number };
}

/** Adds up the monthly revenue reports of a range; concepts and methods come out biggest first. */
export function aggregateRevenue(reports: readonly RevenueReport[]): RevenueTotals {
  const concepts = new Map<IncomeConcept, number>();
  const methods = new Map<PaymentMethod, number>();
  for (const report of reports) {
    for (const { concept, total } of report.byConcept) concepts.set(concept, (concepts.get(concept) ?? 0) + total);
    for (const { method, total } of report.byMethod) methods.set(method, (methods.get(method) ?? 0) + total);
  }
  const biggest = <K>(map: Map<K, number>) => [...map.entries()].sort((a, b) => b[1] - a[1]);
  return {
    total: sum(reports.map((report) => report.total)),
    byConcept: biggest(concepts).map(([concept, total]) => ({ concept, total })),
    byMethod: biggest(methods).map(([method, total]) => ({ method, total })),
    annulled: { count: sum(reports.map((report) => report.annulled.count)), total: sum(reports.map((report) => report.annulled.total)) },
  };
}

/** The expenses dated inside any of the given `YYYY-MM` months. */
export function expensesInMonths(expenses: readonly Expense[], months: readonly string[]): Expense[] {
  return expenses.filter(({ date }) => months.includes(date.slice(0, 7)));
}

/** Spending per category, biggest first; a category with no spending is left out. */
export function expensesByCategory(expenses: readonly Expense[]): Array<{ category: ExpenseCategory; total: number }> {
  const totals = new Map<ExpenseCategory, number>();
  for (const { category, amount } of expenses) totals.set(category, (totals.get(category) ?? 0) + amount);
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([category, total]) => ({ category, total }));
}

/** Spending per month, in the order of `months`. */
export function expensesByMonth(expenses: readonly Expense[], months: readonly string[]): number[] {
  return months.map((month) => sum(expenses.filter(({ date }) => date.startsWith(month)).map(({ amount }) => amount)));
}

export interface CollectionSummary {
  active: number;
  upToDate: number;
  debtors: number;
  deregistered: number;
  /** Wording of the two debt groups, following the deregistration threshold. */
  debtorsLabel: string;
  deregisteredLabel: string;
  /** Pesos owed by every member with debt, as of the list date. */
  owed: number;
  /** Share of the active members with nothing owed, in percent; `undefined` without active members. */
  collectionRate: number | undefined;
  /** Members with debt by number of due (overdue) fees; the last bucket is the threshold or more. */
  byMonths: Array<{ label: string; count: number }>;
  /** The members who owe the most. */
  top: DebtNotice[];
}

const TOP_DEBTORS = 5;
/** Last bucket of the due-fee distribution when the configured threshold could not be read. */
const UNKNOWN_THRESHOLD_BUCKETS = 3;

const dueFees = (count: number) => `${count} ${count === 1 ? 'cuota vencida' : 'cuotas vencidas'}`;

/**
 * Where the collection stands today: who is up to date, who owes and for how many due fees. A member is deregistered from
 * `threshold` due fees on (the editable pricing setting); without it the wording stays generic. Owed months that are not due yet do not count.
 */
export function collectionSummary(rows: readonly DebtNotice[], activeMembers: number, threshold?: number): CollectionSummary {
  const deregistered = rows.filter(({ standing }) => standing === 'deregistered').length;
  const upToDate = Math.max(0, activeMembers - rows.length);
  const last = Math.max(1, threshold ?? UNKNOWN_THRESHOLD_BUCKETS);
  const byMonths = Array.from({ length: last }, (_unused, index) => {
    const due = index + 1;
    const open = due === last;
    return {
      label: open ? `${due} o más vencidas` : dueFees(due),
      count: rows.filter(({ dueMonthCount }) => (open ? dueMonthCount >= due : dueMonthCount === due)).length,
    };
  });
  const debtorsMax = threshold === undefined ? undefined : threshold - 1;
  return {
    active: activeMembers,
    upToDate,
    debtors: rows.length - deregistered,
    deregistered,
    debtorsLabel: debtorsMax === undefined ? 'Deben cuotas vencidas' : debtorsMax <= 1 ? 'Deben 1 cuota vencida' : `Deben hasta ${dueFees(debtorsMax)}`,
    deregisteredLabel: threshold === undefined ? 'De baja' : `De baja (${threshold} o más vencidas)`,
    owed: sum(rows.map(({ total }) => total)),
    collectionRate: activeMembers > 0 ? (upToDate / activeMembers) * 100 : undefined,
    byMonths,
    top: [...rows].sort((a, b) => b.total - a.total).slice(0, TOP_DEBTORS),
  };
}
