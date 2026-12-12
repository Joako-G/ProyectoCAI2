/** A cell as the sheet shows it: text, a number, an ISO date (YYYY-MM-DD) as text, or nothing. */
export type HistoryCell = string | number | null;

/** One receipt row of a monthly sheet (RF-28). `cells` run from column A to the TOTAL column, exactly as the sheet shows them. */
export interface HistoryReceipt {
  /** The row number in the sheet (the header is row 1). */
  rowNumber: number;
  receiptNumber: string | null;
  /** ISO date (YYYY-MM-DD), or null when the date cell is empty or not a date. */
  date: string | null;
  name: string | null;
  dni: string | null;
  /** The value of the TOTAL column, or null when it is empty. */
  total: number | null;
  /** True when the row sits one column to the right of the usual layout; `cells` stay as written. */
  shifted: boolean;
  cells: HistoryCell[];
}

export interface SkippedRows {
  /** Daily subtotal rows: no receipt number, no name, only sums. */
  subtotals: number;
  blank: number;
  /** A receipt number (and maybe a date) with nothing else: the numbering filled down in advance. */
  templates: number;
  /** The header row repeated inside the sheet. */
  repeatedHeaders: number;
}

/** One monthly sheet read from the workbook. */
export interface ParsedMonth {
  sheetName: string;
  /** YYYY-MM */
  period: string;
  /** The sheet's own labels, from column A to TOTAL. */
  labels: string[];
  /** Index of the first money column; the money columns run up to the one before TOTAL, which is the last label. */
  moneyFirst: number;
  receipts: HistoryReceipt[];
  /** The sum of every money column and then of TOTAL, over the receipt rows. Same length as the money columns plus one. */
  columnTotals: number[];
  /** The same sums over the sheet's own daily subtotal rows, to cross-check the receipts. */
  subtotalRowTotals: number[];
  skipped: SkippedRows;
  shiftedRows: number;
  receiptsWithoutDate: number;
}

export interface ParsedHistory {
  months: ParsedMonth[];
  /** Monthly sheets the workbook does not have. */
  missingSheets: string[];
}

/** A month as the API lists it. */
export interface HistoryMonth {
  period: string;
  sheetName: string;
  labels: string[];
  moneyFirst: number;
  receiptCount: number;
  /** Same layout as `ParsedMonth.columnTotals`. */
  columnTotals: number[];
  sourceFile: string;
  importedAt: string;
}

/** A receipt row as the API returns it. */
export interface HistoryRow {
  rowNumber: number;
  receiptNumber: string | null;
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
  /** True when more rows matched than are returned. */
  truncated: boolean;
}

/** What a stored import records about where it came from. */
export interface ImportSource {
  fileName: string;
  importedAt: string;
}
