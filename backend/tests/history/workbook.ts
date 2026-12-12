import ExcelJS from 'exceljs';

/** The header most monthly sheets use: TOTAL is column N, and scratch columns follow it. */
export const STANDARD_HEADER = [
  'RECIBO', 'FECHA', 'APELLIDO Y NOMBRE', 'DNI', 'CONCEPTO', 'RUBRO BALANCE', 'CELULAR', 'MES',
  'INSCRIPCION/ PRUEBA', 'C.SOC', 'ACTVIDAD', 'RECARGO/CARNET', 'ALQUILERES', 'TOTAL', '', 'EFECTIVO',
];

/** The header of the sheets with a COLONIA column: everything after it moves one place right and TOTAL is column O. */
export const COLONIA_HEADER = [
  'RECIBO', 'FECHA', 'APELLIDO Y NOMBRE', 'DNI', 'CONCEPTO', 'RUBRO BALANCE', 'CELULAR', 'MES',
  'INSCRIPCION/ PRUEBA', 'COLONIA', 'C.SOC', 'ACTVIDAD', 'RECARGO/CARNET', 'ALQUILERES', 'TOTAL', '', 'EFECTIVO',
];

export const MONTHLY_SHEETS = ['SEPT', 'OCTUBRE', 'NOV', 'DIC', 'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO'];

export type SheetRows = { header?: readonly unknown[]; rows?: readonly (readonly unknown[])[] };

export const day = (month: number, date: number, year = 2025): Date => new Date(Date.UTC(year, month - 1, date));

/** A workbook with the monthly sheets (empty unless given) plus a summary sheet that must be ignored. */
export function buildWorkbook(sheets: Record<string, SheetRows> = {}, only: readonly string[] = MONTHLY_SHEETS): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  for (const name of only) {
    const sheet = workbook.addWorksheet(name);
    const { header = STANDARD_HEADER, rows = [] } = sheets[name] ?? {};
    sheet.addRow([...header]);
    for (const row of rows) sheet.addRow([...row]);
  }
  const summary = workbook.addWorksheet('RESUMEN');
  summary.addRow(['ALQUILERES', 'TOTAL']);
  summary.addRow(['Salon', 1]);
  return workbook;
}
