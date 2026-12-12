import type ExcelJS from 'exceljs';
import type { HistoryCell, HistoryReceipt, ParsedHistory, ParsedMonth, SkippedRows } from './history.types.js';

// The club's school year: the twelve monthly sheets, in the order the workbook keeps them (September 2025 to August 2026).
const MONTHLY_SHEETS: readonly { name: string; period: string }[] = [
  { name: 'SEPT', period: '2025-09' },
  { name: 'OCTUBRE', period: '2025-10' },
  { name: 'NOV', period: '2025-11' },
  { name: 'DIC', period: '2025-12' },
  { name: 'ENERO', period: '2026-01' },
  { name: 'FEBRERO', period: '2026-02' },
  { name: 'MARZO', period: '2026-03' },
  { name: 'ABRIL', period: '2026-04' },
  { name: 'MAYO', period: '2026-05' },
  { name: 'JUNIO', period: '2026-06' },
  { name: 'JULIO', period: '2026-07' },
  { name: 'AGOSTO', period: '2026-08' },
];

// Column positions (zero-based) of a receipt row: number, date, name, DNI. A shifted row has all four one place further.
const RECEIPT_NUMBER = 0;
const DATE = 1;
const NAME = 2;
const DNI = 3;
// The first column after the DNI: concept, rubro, phone, month and the amounts.
const AFTER_DNI = 4;
// Without a MES label the money columns start after column H.
const DEFAULT_MONTH_COLUMN = 7;

interface ReadCell {
  value: HistoryCell;
  isDate: boolean;
}

const EXCEL_DAY_ZERO = Date.UTC(1899, 11, 30);
const EMPTY: ReadCell = { value: null, isDate: false };

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function text(value: string): ReadCell {
  return { value: value.trim() === '' ? null : value, isDate: false };
}

/** The value Excel shows for a cell: the cached result of a formula, never its text. */
function readValue(raw: ExcelJS.CellValue | undefined): ReadCell {
  if (raw === null || raw === undefined) return EMPTY;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return EMPTY;
    // A cell that holds 0 with a date format is no date at all.
    return raw.getTime() === EXCEL_DAY_ZERO ? { value: 0, isDate: false } : { value: isoDate(raw), isDate: true };
  }
  if (typeof raw === 'number') return { value: raw, isDate: false };
  if (typeof raw === 'string') return text(raw);
  if (typeof raw === 'boolean') return { value: raw ? 'VERDADERO' : 'FALSO', isDate: false };
  if ('error' in raw) return text(String(raw.error));
  if ('richText' in raw) return text(raw.richText.map((part) => part.text).join(''));
  if ('hyperlink' in raw) return text(String(raw.text ?? ''));
  // A formula (shared or not): only its cached result counts. A formula without a cached result shows nothing.
  if ('formula' in raw || 'sharedFormula' in raw) return 'result' in raw ? readValue(raw.result as ExcelJS.CellValue) : EMPTY;
  return EMPTY;
}

/** exceljs drops a formula result of 0 from `value` and keeps it only in `result`; Excel shows that 0. */
function readCell(cell: ExcelJS.Cell): ReadCell {
  return cell.result === 0 ? { value: 0, isDate: false } : readValue(cell.value);
}

function label(raw: ExcelJS.CellValue | undefined): string {
  const { value } = readValue(raw);
  return value === null ? '' : String(value).trim();
}

const money = (cell: HistoryCell | undefined): number | null => (typeof cell === 'number' ? cell : null);
const round2 = (value: number) => Math.round(value * 100) / 100;

function displayText(cell: HistoryCell | undefined): string | null {
  if (cell === null || cell === undefined) return null;
  return String(cell).trim() === '' ? null : String(cell).trim();
}

interface Layout {
  labels: string[];
  moneyFirst: number;
  totalIndex: number;
}

function readLayout(sheet: ExcelJS.Worksheet): Layout {
  const header = sheet.getRow(1);
  const width = Math.max(sheet.columnCount, header.cellCount);
  const all: string[] = [];
  for (let column = 1; column <= width; column += 1) all.push(label(header.getCell(column).value));
  const totalIndex = all.findIndex((value) => value.toUpperCase() === 'TOTAL');
  if (totalIndex < 0) throw new Error(`Sheet ${sheet.name} has no TOTAL column in its header row.`);
  const month = all.findIndex((value) => value.toUpperCase() === 'MES');
  return { labels: all.slice(0, totalIndex + 1), moneyFirst: (month >= 0 ? month : DEFAULT_MONTH_COLUMN) + 1, totalIndex };
}

function readRow(row: ExcelJS.Row, width: number): ReadCell[] {
  const cells: ReadCell[] = [];
  for (let column = 1; column <= width; column += 1) cells.push(readCell(row.getCell(column)));
  return cells;
}

const isNumber = (cell: ReadCell | undefined) => typeof cell?.value === 'number' || (typeof cell?.value === 'string' && !cell.isDate && /^\d+$/.test(cell.value.trim()));
const isName = (cell: ReadCell | undefined) => typeof cell?.value === 'string' && !cell.isDate;

// A block pasted one column to the right: nothing in A, the receipt number in B, a real date in C and the name in D.
function isShifted(cells: ReadCell[]): boolean {
  return cells[0]?.value == null && isNumber(cells[1]) && cells[2]?.isDate === true && isName(cells[3]);
}

// The header repeated inside a sheet, in its usual place or shifted one column.
function isRepeatedHeader(cells: ReadCell[]): boolean {
  return [cells[0], cells[1]].some((cell) => typeof cell?.value === 'string' && cell.value.trim().toUpperCase() === 'RECIBO');
}

function receiptNumberText(cell: ReadCell | undefined): string | null {
  if (!cell || cell.isDate || cell.value === null) return null;
  return String(cell.value).trim() || null;
}

function parseMonth(sheet: ExcelJS.Worksheet, period: string): ParsedMonth {
  const { labels, moneyFirst, totalIndex } = readLayout(sheet);
  const width = totalIndex + 1;
  const moneyCount = width - moneyFirst;
  const receipts: HistoryReceipt[] = [];
  const sums = new Array<number>(moneyCount).fill(0);
  const subtotalSums = new Array<number>(moneyCount).fill(0);
  const skipped: SkippedRows = { subtotals: 0, blank: 0, templates: 0, repeatedHeaders: 0 };
  let shiftedRows = 0;
  let receiptsWithoutDate = 0;

  const addTo = (target: number[], cells: HistoryCell[]) => {
    for (let index = 0; index < moneyCount; index += 1) target[index]! += money(cells[moneyFirst + index]) ?? 0;
  };

  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const read = readRow(sheet.getRow(rowNumber), width);
    const cells = read.map((cell) => cell.value);
    if (cells.every((cell) => cell === null)) {
      skipped.blank += 1;
      continue;
    }
    if (isRepeatedHeader(read)) {
      skipped.repeatedHeaders += 1;
      continue;
    }

    const shifted = isShifted(read);
    const offset = shifted ? 1 : 0;
    const number = receiptNumberText(read[RECEIPT_NUMBER + offset]);
    const dateCell = read[DATE + offset];
    const name = isName(read[NAME + offset]) ? displayText(cells[NAME + offset]) : null;
    const amounts = cells.slice(moneyFirst).map(money);
    const hasAmount = amounts.some((amount) => amount !== null && amount !== 0);
    // Anything after the DNI (concept, rubro, phone, month, an amount) other than a zero, so a row that holds only its numbering is not a receipt.
    const hasContent = cells.slice(AFTER_DNI + offset).some((cell) => cell !== null && cell !== 0);

    if (name === null && number === null) {
      if (hasAmount) {
        skipped.subtotals += 1;
        addTo(subtotalSums, cells);
      } else {
        skipped.blank += 1;
      }
      continue;
    }
    if (name === null && !hasContent) {
      skipped.templates += 1;
      continue;
    }

    if (shifted) shiftedRows += 1;
    const date = dateCell?.isDate ? (dateCell.value as string) : null;
    if (date === null) receiptsWithoutDate += 1;
    receipts.push({
      rowNumber,
      receiptNumber: number,
      date,
      name,
      dni: displayText(cells[DNI + offset]),
      total: money(cells[totalIndex]),
      shifted,
      cells,
    });
    addTo(sums, cells);
  }

  return {
    sheetName: sheet.name,
    period,
    labels,
    moneyFirst,
    receipts,
    columnTotals: sums.map(round2),
    subtotalRowTotals: subtotalSums.map(round2),
    skipped,
    shiftedRows,
    receiptsWithoutDate,
  };
}

/**
 * Reads the club's income workbook (RF-28) into its twelve monthly sheets. Pure: it only reads the given workbook.
 * Values stay as written: no concept normalization and no name fixes. Other sheets (summaries, copies) are ignored.
 */
export function parseHistoryWorkbook(workbook: ExcelJS.Workbook): ParsedHistory {
  const months: ParsedMonth[] = [];
  const missingSheets: string[] = [];
  for (const { name, period } of MONTHLY_SHEETS) {
    const sheet = workbook.getWorksheet(name);
    if (sheet) months.push(parseMonth(sheet, period));
    else missingSheets.push(name);
  }
  return { months, missingSheets };
}
