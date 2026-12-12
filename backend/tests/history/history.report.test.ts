import { describe, expect, it } from 'vitest';
import { parseHistoryWorkbook } from '../../src/modules/history/history.parser.js';
import { formatHistoryReport, subtotalsAgree } from '../../src/modules/history/history.report.js';
import { buildWorkbook, day } from './workbook.js';

const rows = [
  [1, day(9, 1), 'Ana Perez', null, 'CUOTA', 'ACTIVIDAD', null, 'SEPT', null, 1000, null, null, null, 1000],
  [null, null, day(9, 1), null, null, null, null, null, null, 1000, null, null, null, 1000],
];

describe('formatHistoryReport', () => {
  const history = parseHistoryWorkbook(buildWorkbook({ SEPT: { rows } }, ['SEPT']));
  const report = formatHistoryReport(history, { dryRun: true });

  it('prints, per sheet, the receipt count and the sum of each money column and of TOTAL under the sheet own labels', () => {
    expect(report).toContain('Dry run: nothing is written.');
    expect(report).toContain('SEPT (2025-09): 1 receipts');
    expect(report).toContain('  C.SOC: 1.000');
    expect(report).toContain('  TOTAL: 1.000');
    expect(report).toContain('skipped: 1 daily subtotal rows');
    expect(report).toContain('cross-check with the sheet\'s own daily subtotals: equal');
  });

  it('lists the monthly sheets the workbook lacks', () => {
    expect(report).toContain('Missing monthly sheets: ');
    expect(report).toContain('OCTUBRE');
  });

  it('flags a sheet whose own subtotals disagree with its receipts', () => {
    const [sept] = history.months;
    expect(subtotalsAgree(sept!)).toBe(true);
    expect(subtotalsAgree({ ...sept!, subtotalRowTotals: [0, 0, 0, 0, 0, 5] })).toBe(false);
  });
});
