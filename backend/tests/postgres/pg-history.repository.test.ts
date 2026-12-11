import { expect, it } from 'vitest';
import { parseHistoryWorkbook } from '../../src/modules/history/history.parser.js';
import type { HistoryRepository } from '../../src/modules/history/history.repository.js';
import { createPgHistoryRepository } from '../../src/modules/history/pg-history.repository.js';
import { buildWorkbook, COLONIA_HEADER, day } from '../history/workbook.js';
import { describeRepositoryContract } from '../helpers/postgres.js';

const source = { fileName: 'ingresos.xlsx', importedAt: '2026-12-11T15:00:00.000Z' };

const row = (number: number, date: Date, name: string, dni: number | null, amount: number) =>
  [number, date, name, dni, 'CUOTA', 'ACTIVIDAD', null, 'MES', null, amount, null, null, null, amount];

const history = () => parseHistoryWorkbook(buildWorkbook({
  SEPT: { rows: [row(1, day(9, 1), 'Ana Perez', 12345678, 1000), row(2, day(9, 1), 'Beto Gomez', 22333444, 2500.5)] },
  DIC: {
    header: COLONIA_HEADER,
    rows: [[3, day(12, 2), 'Ana Perez', 12345678, 'CUOTA', 'ACTIVIDAD', null, 'DIC', null, null, 700, null, null, null, 700]],
  },
}));

function historyContract(repository: () => HistoryRepository) {
  it('lists nothing before the first import', async () => {
    expect(await repository().listMonths()).toEqual([]);
    expect(await repository().getMonth('2025-09')).toBeUndefined();
  });

  it('lists the months in workbook order with their own labels, counts and totals', async () => {
    await repository().replaceAll(history(), source);
    const months = await repository().listMonths();
    expect(months).toHaveLength(12);
    expect(months.map((month) => month.sheetName).slice(0, 4)).toEqual(['SEPT', 'OCTUBRE', 'NOV', 'DIC']);
    expect(months[0]).toMatchObject({ period: '2025-09', receiptCount: 2, moneyFirst: 8, sourceFile: 'ingresos.xlsx', importedAt: '2026-12-11T15:00:00.000Z' });
    expect(months[0]!.columnTotals).toEqual([0, 3500.5, 0, 0, 0, 3500.5]);
    expect(months[3]!.labels[9]).toBe('COLONIA');
    expect(months[3]!.labels).toHaveLength(15);
  });

  it('returns the rows of a month in sheet order with the cells as written', async () => {
    await repository().replaceAll(history(), source);
    const month = await repository().getMonth('2025-09');
    expect(month!.month.sheetName).toBe('SEPT');
    expect(month!.rows).toEqual([
      { rowNumber: 2, receiptNumber: '1', date: '2025-09-01', name: 'Ana Perez', dni: '12345678', total: 1000, cells: [1, '2025-09-01', 'Ana Perez', 12345678, 'CUOTA', 'ACTIVIDAD', null, 'MES', null, 1000, null, null, null, 1000] },
      { rowNumber: 3, receiptNumber: '2', date: '2025-09-01', name: 'Beto Gomez', dni: '22333444', total: 2500.5, cells: [2, '2025-09-01', 'Beto Gomez', 22333444, 'CUOTA', 'ACTIVIDAD', null, 'MES', null, 2500.5, null, null, null, 2500.5] },
    ]);
    expect(await repository().getMonth('2026-08')).toMatchObject({ rows: [] });
    expect(await repository().getMonth('2027-01')).toBeUndefined();
  });

  it('replaces the previous import instead of adding to it', async () => {
    await repository().replaceAll(history(), source);
    await repository().replaceAll(history(), { ...source, fileName: 'again.xlsx' });
    const months = await repository().listMonths();
    expect(months).toHaveLength(12);
    expect(months[0]!.sourceFile).toBe('again.xlsx');
    expect((await repository().getMonth('2025-09'))!.rows).toHaveLength(2);
  });

  it('keeps the old import when the new one fails halfway', async () => {
    await repository().replaceAll(history(), source);
    const broken = history();
    broken.months[5]!.period = broken.months[4]!.period;
    await expect(repository().replaceAll(broken, { ...source, fileName: 'broken.xlsx' })).rejects.toThrow();
    const months = await repository().listMonths();
    expect(months[0]!.sourceFile).toBe('ingresos.xlsx');
    expect((await repository().getMonth('2025-09'))!.rows).toHaveLength(2);
  });

  it('finds a name fragment in any month, ignoring case, and says which month', async () => {
    await repository().replaceAll(history(), source);
    const hits = await repository().search({ kind: 'name', text: 'ana PEREZ' }, 50);
    expect(hits.map((hit) => [hit.period, hit.sheetName, hit.rowNumber])).toEqual([['2025-09', 'SEPT', 2], ['2025-12', 'DIC', 2]]);
    expect(await repository().search({ kind: 'name', text: 'zzz' }, 50)).toEqual([]);
  });

  it('treats % and _ in a name search as plain characters', async () => {
    await repository().replaceAll(history(), source);
    expect(await repository().search({ kind: 'name', text: '%' }, 50)).toEqual([]);
    expect(await repository().search({ kind: 'name', text: 'Ana_Perez' }, 50)).toEqual([]);
  });

  it('finds a DNI fragment or an exact receipt number', async () => {
    await repository().replaceAll(history(), source);
    expect((await repository().search({ kind: 'digits', digits: '22333444' }, 50)).map((hit) => hit.name)).toEqual(['Beto Gomez']);
    expect((await repository().search({ kind: 'digits', digits: '3' }, 50)).map((hit) => hit.receiptNumber)).toContain('3');
    expect((await repository().search({ kind: 'digits', digits: '12345678' }, 50))).toHaveLength(2);
  });

  it('returns at most the limit', async () => {
    await repository().replaceAll(history(), source);
    expect(await repository().search({ kind: 'name', text: 'a' }, 2)).toHaveLength(2);
  });
}

describeRepositoryContract('pg history', (pool) => createPgHistoryRepository(pool), historyContract);
