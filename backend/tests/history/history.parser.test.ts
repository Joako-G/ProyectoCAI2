import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseHistoryWorkbook } from '../../src/modules/history/history.parser.js';
import { buildWorkbook, COLONIA_HEADER, day, MONTHLY_SHEETS, STANDARD_HEADER } from './workbook.js';

// number, date, name, DNI, concept, rubro, phone, month, then the five money columns and TOTAL.
const receipt = (number: unknown, date: Date | null, name: string | null, dni: unknown, concept: string | null, mes: string | null, amounts: (number | null)[], total: unknown) =>
  [number, date, name, dni, concept, 'ACTIVIDAD', null, mes, ...amounts, total];

describe('parseHistoryWorkbook: sheets', () => {
  it('reads the twelve monthly sheets in order, with their period, and ignores every other sheet', () => {
    const { months, missingSheets } = parseHistoryWorkbook(buildWorkbook());
    expect(months.map((month) => month.sheetName)).toEqual(MONTHLY_SHEETS);
    expect(months.map((month) => month.period)).toEqual([
      '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08',
    ]);
    expect(missingSheets).toEqual([]);
  });

  it('names the monthly sheets the workbook lacks', () => {
    const { months, missingSheets } = parseHistoryWorkbook(buildWorkbook({}, ['SEPT', 'NOV']));
    expect(months.map((month) => month.sheetName)).toEqual(['SEPT', 'NOV']);
    expect(missingSheets).toContain('OCTUBRE');
    expect(missingSheets).toHaveLength(10);
  });
});

describe('parseHistoryWorkbook: header', () => {
  it('keeps the own labels up to TOTAL and drops the scratch columns to its right', () => {
    const [sept] = parseHistoryWorkbook(buildWorkbook()).months;
    expect(sept!.labels).toEqual(STANDARD_HEADER.slice(0, 14));
    expect(sept!.moneyFirst).toBe(8);
  });

  it('follows TOTAL when a COLONIA column moves it to O', () => {
    const dic = parseHistoryWorkbook(buildWorkbook({ DIC: { header: COLONIA_HEADER } })).months[3]!;
    expect(dic.labels).toHaveLength(15);
    expect(dic.labels[9]).toBe('COLONIA');
    expect(dic.labels[14]).toBe('TOTAL');
    expect(dic.moneyFirst).toBe(8);
  });

  it('fails a monthly sheet without a TOTAL column instead of guessing', () => {
    expect(() => parseHistoryWorkbook(buildWorkbook({ SEPT: { header: ['RECIBO', 'FECHA'] } }))).toThrow(/SEPT.*TOTAL/);
  });
});

describe('parseHistoryWorkbook: receipt rows', () => {
  const sept = (rows: unknown[][]) => parseHistoryWorkbook(buildWorkbook({ SEPT: { rows } })).months[0]!;

  it('reads number, ISO date, name, DNI text, total and the cells as shown', () => {
    const month = sept([receipt(1, day(9, 1), 'Ana Perez', 12345678, 'CUOTA', 'SEPT', [null, 5000, null, null, null], 5000)]);
    expect(month.receipts).toEqual([
      {
        rowNumber: 2, receiptNumber: '1', date: '2025-09-01', name: 'Ana Perez', dni: '12345678', total: 5000, shifted: false,
        cells: [1, '2025-09-01', 'Ana Perez', 12345678, 'CUOTA', 'ACTIVIDAD', null, 'SEPT', null, 5000, null, null, null, 5000],
      },
    ]);
  });

  it('takes the cached value of a formula, never its text', () => {
    const month = sept([
      [{ formula: 'A1+1', result: 2 }, day(9, 1), 'Ana Perez', null, 'CUOTA', null, null, 'SEPT', null, { formula: 'SUM(1,2)', result: 3000 }, null, null, null, { formula: 'SUM(I2:M2)', result: 3000 }],
      [{ formula: 'A2+1', result: 3 }, day(9, 1), 'Beto Gomez', null, 'CUOTA', null, null, 'SEPT', null, 100, null, null, null, { formula: 'SUM(I3:M3)' }],
    ]);
    expect(month.receipts[0]).toMatchObject({ receiptNumber: '2', total: 3000 });
    expect(month.receipts[0]!.cells[9]).toBe(3000);
    expect(month.receipts[1]).toMatchObject({ receiptNumber: '3', total: null });
    expect(month.receipts[1]!.cells[13]).toBeNull();
  });

  it('keeps the zero a formula shows, as in an annulled receipt', () => {
    const month = sept([receipt(1, day(9, 1), 'ANULADO', null, null, null, [null, null, null, null, null], { formula: 'SUM(I2:M2)', result: 0 })]);
    expect(month.receipts[0]!.total).toBe(0);
    expect(month.receipts[0]!.cells[13]).toBe(0);
  });

  it('takes a zero formatted as a date as a receipt without a date, not as 1899', () => {
    const month = sept([receipt(1, new Date(Date.UTC(1899, 11, 30)), 'Ana Perez', null, 'CUOTA', 'SEPT', [null, 5000, null, null, null], 5000)]);
    expect(month.receipts[0]!.date).toBeNull();
    expect(month.receipts[0]!.cells[1]).toBe(0);
    expect(month.receiptsWithoutDate).toBe(1);
  });

  it('keeps ANULADO, balance, ticket and rental rows as ordinary rows with their values untouched', () => {
    const month = sept([
      receipt(1, day(9, 1), 'ANULADO', null, null, null, [null, null, null, null, null], null),
      receipt(2, day(9, 1), 'SALDO REC 1500', null, 'SALDO', null, [null, 700, null, null, null], 700),
      receipt(3, day(9, 1), 'VENTA ENTRADAS', null, 'BASQ,M', null, [null, null, null, null, 1200], 1200),
    ]);
    expect(month.receipts.map((r) => r.name)).toEqual(['ANULADO', 'SALDO REC 1500', 'VENTA ENTRADAS']);
    expect(month.receipts[2]!.cells[4]).toBe('BASQ,M');
  });

  it('keeps a row with a receipt number and an amount but no name', () => {
    const month = sept([receipt(5, day(9, 2), null, null, 'CUOTA', 'SEPT', [null, 2500, null, null, null], 2500)]);
    expect(month.receipts).toHaveLength(1);
    expect(month.receipts[0]).toMatchObject({ receiptNumber: '5', name: null, total: 2500 });
  });

  it('adds up every money column and TOTAL over the receipt rows only', () => {
    const month = sept([
      receipt(1, day(9, 1), 'Ana Perez', null, 'CUOTA', 'SEPT', [1000, 2000.5, null, null, null], 3000.5),
      receipt(2, day(9, 1), 'Beto Gomez', null, 'CUOTA', 'SEPT', [null, 500, null, null, 300], 800),
      [null, null, day(9, 1), null, null, null, null, null, 1000, 2500.5, null, null, 300, 3800.5],
    ]);
    expect(month.columnTotals).toEqual([1000, 2500.5, 0, 0, 300, 3800.5]);
    expect(month.receipts).toHaveLength(2);
  });

  it('counts a receipt with no date, so a gap is visible', () => {
    const month = sept([receipt(1, null, 'Ana Perez', null, 'CUOTA', 'SEPT', [null, 100, null, null, null], 100)]);
    expect(month.receipts[0]!.date).toBeNull();
    expect(month.receiptsWithoutDate).toBe(1);
  });
});

describe('parseHistoryWorkbook: rows that are not receipts', () => {
  const sept = (rows: unknown[][]) => parseHistoryWorkbook(buildWorkbook({ SEPT: { rows } })).months[0]!;

  it('skips daily subtotal rows, blank rows and template rows, and says how many', () => {
    const month = sept([
      receipt(1, day(9, 1), 'Ana Perez', null, 'CUOTA', 'SEPT', [null, 1000, null, null, null], 1000),
      [null, null, day(9, 1), null, null, null, null, null, null, 1000, null, null, null, 1000],
      [],
      [{ formula: 'A2+1', result: 2 }, day(9, 2), null, null, null, null, null, null, null, null, null, null, null, { formula: 'SUM(I4:M4)', result: 0 }],
    ]);
    expect(month.receipts.map((r) => r.rowNumber)).toEqual([2]);
    expect(month.skipped).toEqual({ subtotals: 1, blank: 1, templates: 1, repeatedHeaders: 0 });
    expect(month.subtotalRowTotals).toEqual([0, 1000, 0, 0, 0, 1000]);
  });

  it('skips a header repeated inside the sheet', () => {
    const month = sept([
      receipt(1, day(9, 1), 'Ana Perez', null, 'CUOTA', 'SEPT', [null, 1000, null, null, null], 1000),
      [...STANDARD_HEADER],
    ]);
    expect(month.receipts).toHaveLength(1);
    expect(month.skipped.repeatedHeaders).toBe(1);
  });
});

describe('parseHistoryWorkbook: rows shifted one column to the right', () => {
  const nov = (rows: unknown[][]) => parseHistoryWorkbook(buildWorkbook({ NOV: { rows } })).months[2]!;
  // Receipt number in B, date in C, name in D, as in a block pasted one column too far right.
  const shifted = [null, 700, day(11, 4), 'Carla Diaz', 33445566, 'CUOTA', 'ACTIVIDAD', null, 'NOV', null, null, null, null, 4000];

  it('reads the number, date, name and DNI from the shifted place and keeps the cells as they are', () => {
    const month = nov([shifted]);
    expect(month.receipts).toHaveLength(1);
    expect(month.receipts[0]).toMatchObject({ receiptNumber: '700', date: '2025-11-04', name: 'Carla Diaz', dni: '33445566', shifted: true });
    expect(month.receipts[0]!.cells.slice(0, 5)).toEqual([null, 700, '2025-11-04', 'Carla Diaz', 33445566]);
    expect(month.shiftedRows).toBe(1);
  });

  it('does not take a shifted row for a daily subtotal and a normal row stays unshifted', () => {
    const month = nov([shifted, receipt(1, day(11, 5), 'Dora Luna', null, 'CUOTA', 'NOV', [null, 100, null, null, null], 100)]);
    expect(month.receipts.map((r) => r.shifted)).toEqual([true, false]);
    expect(month.skipped.subtotals).toBe(0);
  });
});

describe('parseHistoryWorkbook: a saved file', () => {
  it('reads the cached results of formulas after the workbook is written and loaded again', async () => {
    const source = buildWorkbook({
      SEPT: { rows: [[{ formula: '1+1', result: 7 }, day(9, 1), 'Ana Perez', null, 'CUOTA', null, null, 'SEPT', null, { formula: '500+500', result: 1000 }, null, null, null, { formula: 'SUM(I2:M2)', result: 1000 }]] },
    });
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load((await source.xlsx.writeBuffer()) as ExcelJS.Buffer);
    const [first] = parseHistoryWorkbook(loaded).months[0]!.receipts;
    expect(first).toMatchObject({ receiptNumber: '7', date: '2025-09-01', total: 1000 });
  });
});
