import { NETWORK_ERROR_MESSAGE } from '../../disciplines/hooks/useDisciplinesList';
import { ApiError } from '../../members/services/members-api';
import { formatIsoDate } from '../../members/utils/member-format';
import type { HistoryCell, HistoryRow } from '../types/history';

// Whole pesos as everywhere in the app, but the club's sheets may hold a decimal, which is kept.
const AMOUNT = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `$ 15.000`, or `$ 2.500,5` when the sheet holds a decimal. */
export const formatHistoryAmount = (amount: number) => `$ ${AMOUNT.format(amount)}`;

/** A cell as the sheet shows it: dates as day/month/year, amounts as pesos in a money column, everything else as written. */
export function formatCell(cell: HistoryCell, isMoney: boolean): string {
  if (cell === null) return '';
  if (typeof cell === 'number') return isMoney ? formatHistoryAmount(cell) : String(cell);
  return ISO_DATE.test(cell) ? formatIsoDate(cell) : cell;
}

export interface DateGroup {
  /** ISO date, or null for the receipts the sheet gives no date. */
  date: string | null;
  rows: HistoryRow[];
  /** The sum of each money column and then of TOTAL over the group's rows. */
  totals: number[];
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Groups a month's receipts by date, in the order each date first appears in the sheet, with the receipts that have no
 * date last. The totals are the daily subtotal: every money column from `moneyFirst` and then TOTAL.
 */
export function groupByDate(rows: HistoryRow[], moneyFirst: number): DateGroup[] {
  const byDate = new Map<string | null, HistoryRow[]>();
  for (const row of rows) byDate.set(row.date, [...(byDate.get(row.date) ?? []), row]);
  const dated = [...byDate.entries()].filter(([date]) => date !== null);
  const undated = byDate.has(null) ? [[null, byDate.get(null)!] as const] : [];
  return [...dated, ...undated].map(([date, groupRows]) => {
    const width = Math.max(...groupRows.map((row) => row.cells.length)) - moneyFirst;
    const totals = Array.from({ length: Math.max(width, 0) }, (_unused, index) =>
      round2(groupRows.reduce((sum, row) => {
        const cell = row.cells[moneyFirst + index];
        return typeof cell === 'number' ? sum + cell : sum;
      }, 0)));
    return { date, rows: groupRows, totals };
  });
}

/** Spanish copy for a failed read of the history. Backend messages are English and are never shown. */
export function describeLoadError(error: unknown): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  if (error.status === 403) return 'No tiene permiso para ver el histórico.';
  return 'Intente de nuevo.';
}

/** Spanish copy for a failed search. */
export function describeSearchError(error: unknown): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  if (error.status === 400) return 'Escriba al menos 2 caracteres para buscar.';
  if (error.status === 403) return 'No tiene permiso para ver el histórico.';
  return 'Intente de nuevo.';
}
