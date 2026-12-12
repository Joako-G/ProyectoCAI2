import type { HistoryMonth, HistoryMonthRows, HistorySearchHit, ImportSource, ParsedHistory } from './history.types.js';

/** What a search looks for: a name fragment, or digits that match a receipt number or part of a DNI. */
export type HistorySearchQuery = { kind: 'name'; text: string } | { kind: 'digits'; digits: string };

export interface HistoryRepository {
  /** Replaces everything imported before with `history`, in one transaction. */
  replaceAll(history: ParsedHistory, source: ImportSource): Promise<void>;
  /** The imported months in workbook order; empty before the first import. */
  listMonths(): Promise<HistoryMonth[]>;
  /** One month with its receipt rows in sheet order, or undefined when that period was not imported. */
  getMonth(period: string): Promise<HistoryMonthRows | undefined>;
  /** Up to `limit` matching rows across all months, in workbook order. */
  search(query: HistorySearchQuery, limit: number): Promise<HistorySearchHit[]>;
}
