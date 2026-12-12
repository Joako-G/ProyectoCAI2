import type { ParsedHistory, ParsedMonth } from './history.types.js';

const amount = (value: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(value);

function columnLabels(month: ParsedMonth): string[] {
  return month.labels.slice(month.moneyFirst);
}

/** True when the sheet's own daily subtotals add up to the same sums as the receipt rows. */
export function subtotalsAgree(month: ParsedMonth): boolean {
  return month.columnTotals.every((value, index) => value === month.subtotalRowTotals[index]);
}

/** The per-sheet summary the import command prints: receipt count, sum of each money column and of TOTAL, and what was skipped. */
export function formatHistoryReport(history: ParsedHistory, { dryRun }: { dryRun: boolean }): string {
  const lines: string[] = [dryRun ? 'Dry run: nothing is written.' : 'Import summary.'];
  for (const month of history.months) {
    lines.push('', `${month.sheetName} (${month.period}): ${month.receipts.length} receipts`);
    columnLabels(month).forEach((columnLabel, index) => {
      lines.push(`  ${columnLabel || '(no label)'}: ${amount(month.columnTotals[index] ?? 0)}`);
    });
    const { subtotals, blank, templates, repeatedHeaders } = month.skipped;
    lines.push(`  skipped: ${subtotals} daily subtotal rows, ${blank} blank, ${templates} numbering-only, ${repeatedHeaders} repeated headers`);
    lines.push(`  cross-check with the sheet's own daily subtotals: ${subtotalsAgree(month) ? 'equal' : `DIFFERENT (${month.subtotalRowTotals.map(amount).join(' / ')})`}`);
    if (month.shiftedRows > 0) lines.push(`  note: ${month.shiftedRows} rows sit one column to the right; their cells are kept as written`);
    if (month.receiptsWithoutDate > 0) lines.push(`  note: ${month.receiptsWithoutDate} receipts have no date`);
  }
  if (history.missingSheets.length > 0) lines.push('', `Missing monthly sheets: ${history.missingSheets.join(', ')}`);
  const receipts = history.months.reduce((sum, month) => sum + month.receipts.length, 0);
  lines.push('', `${history.months.length} sheets, ${receipts} receipts.`);
  return lines.join('\n');
}
