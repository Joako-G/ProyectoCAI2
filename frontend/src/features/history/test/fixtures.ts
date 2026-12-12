import type { HistoryMonth, HistoryMonthRows, HistoryRow } from '../types/history';

const STANDARD_LABELS = [
  'RECIBO', 'FECHA', 'APELLIDO Y NOMBRE', 'DNI', 'CONCEPTO', 'RUBRO BALANCE', 'CELULAR', 'MES',
  'INSCRIPCION/ PRUEBA', 'C.SOC', 'ACTVIDAD', 'RECARGO/CARNET', 'ALQUILERES', 'TOTAL',
];

export function buildMonth(overrides: Partial<HistoryMonth> = {}): HistoryMonth {
  return {
    period: '2025-09',
    sheetName: 'SEPT',
    labels: STANDARD_LABELS,
    moneyFirst: 8,
    receiptCount: 3,
    columnTotals: [0, 3500, 0, 0, 1200, 4700],
    sourceFile: 'ingresos.xlsx',
    importedAt: '2026-12-11T15:00:00.000Z',
    ...overrides,
  };
}

/** A receipt row: money columns are INSCRIPCION, C.SOC, ACTVIDAD, RECARGO, ALQUILERES and then TOTAL. */
export function buildRow(overrides: Partial<HistoryRow> & { amounts?: (number | null)[] } = {}): HistoryRow {
  const { amounts = [null, 1000, null, null, null, 1000], ...rest } = overrides;
  const row = { rowNumber: 2, receiptNumber: '1', date: '2025-09-01', name: 'Ana Perez', dni: '12345678', total: null, ...rest };
  return {
    ...row,
    total: row.total ?? amounts[5] ?? null,
    cells: [Number(row.receiptNumber), row.date, row.name, row.dni === null ? null : Number(row.dni), 'CUOTA', 'ACTIVIDAD', null, 'SEPT', ...amounts],
  };
}

export const SEPT_ROWS: HistoryRow[] = [
  buildRow({ rowNumber: 2, receiptNumber: '1', name: 'Ana Perez', amounts: [null, 1000, null, null, null, 1000] }),
  buildRow({ rowNumber: 3, receiptNumber: '2', name: 'Beto Gomez', dni: '22333444', amounts: [null, 2500, null, null, 700, 3200] }),
  buildRow({ rowNumber: 4, receiptNumber: '3', date: '2025-09-02', name: 'ANULADO', dni: null, amounts: [null, null, null, null, 500, 500] }),
];

export const DIC_LABELS = [...STANDARD_LABELS.slice(0, 9), 'COLONIA', ...STANDARD_LABELS.slice(9)];

export function septMonth(): HistoryMonthRows {
  return { month: buildMonth(), rows: SEPT_ROWS };
}

export function dicMonth(): HistoryMonthRows {
  const month = buildMonth({ period: '2025-12', sheetName: 'DIC', labels: DIC_LABELS, receiptCount: 1, columnTotals: [0, 0, 700, 0, 0, 0, 700] });
  const row: HistoryRow = {
    rowNumber: 2, receiptNumber: '9', date: '2025-12-02', name: 'Carla Diaz', dni: null, total: 700,
    cells: [9, '2025-12-02', 'Carla Diaz', null, 'CUOTA', 'ACTIVIDAD', null, 'DIC', null, null, 700, null, null, null, 700],
  };
  return { month, rows: [row] };
}
