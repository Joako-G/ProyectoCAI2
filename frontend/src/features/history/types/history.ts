/** A cell as the club's sheet shows it: text, a number, an ISO date as text (YYYY-MM-DD) or nothing. */
export type HistoryCell = string | number | null;

/** One imported month (a sheet of the club's income workbook), with the sheet's own column labels. */
export interface HistoryMonth {
  /** YYYY-MM */
  period: string;
  /** The sheet's name in the workbook, such as `SEPT`. */
  sheetName: string;
  /** Labels from column A to TOTAL, as the sheet writes them. */
  labels: string[];
  /** Index of the first money column; the money columns run up to the last label, which is TOTAL. */
  moneyFirst: number;
  receiptCount: number;
  /** The sum of each money column and then of TOTAL. */
  columnTotals: number[];
  sourceFile: string;
  importedAt: string;
}

export interface HistoryRow {
  rowNumber: number;
  receiptNumber: string | null;
  /** ISO date, or null when the sheet has no date for the receipt. */
  date: string | null;
  name: string | null;
  dni: string | null;
  total: number | null;
  cells: HistoryCell[];
}

export interface HistoryMonthRows {
  month: HistoryMonth;
  rows: HistoryRow[];
}

export interface HistorySearchHit extends HistoryRow {
  period: string;
  sheetName: string;
}

export interface HistorySearchResult {
  results: HistorySearchHit[];
  /** True when more rows matched than the server returns. */
  truncated: boolean;
}
