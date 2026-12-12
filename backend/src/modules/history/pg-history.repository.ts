import type pg from 'pg';
import { withTransaction } from '../../database/transaction.js';
import type { HistoryRepository } from './history.repository.js';
import type { HistoryCell, HistoryMonth, HistoryRow, HistorySearchHit, ParsedMonth } from './history.types.js';

interface MonthRow extends Omit<HistoryMonth, 'importedAt'> {
  importedAt: Date;
}

// numeric columns come back as float8 so a club amount (at most two decimals) is a plain number, and dates as text so a
// club date never passes through a JavaScript Date and its time zone.
const MONTH_COLUMNS = `m.period, m.sheet_name AS "sheetName", m.labels, m.money_first AS "moneyFirst", m.receipt_count AS "receiptCount",
  m.column_totals::float8[] AS "columnTotals", m.source_file AS "sourceFile", m.imported_at AS "importedAt"`;
const ROW_COLUMNS = `r.sheet_row AS "rowNumber", r.receipt_number AS "receiptNumber", r.receipt_date::text AS date, r.name, r.dni, r.total::float8 AS total, r.cells`;

type RowRecord = HistoryRow & { cells: HistoryCell[] };

const toMonth = ({ importedAt, ...rest }: MonthRow): HistoryMonth => ({ ...rest, importedAt: importedAt.toISOString() });

// % and _ are wildcards in LIKE; a person searching for them means the characters.
const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&');

function receiptRecords(month: ParsedMonth) {
  return month.receipts.map((receipt) => ({
    sheet_row: receipt.rowNumber,
    cells: receipt.cells,
    receipt_number: receipt.receiptNumber,
    receipt_date: receipt.date,
    name: receipt.name,
    dni: receipt.dni,
    total: receipt.total,
  }));
}

/** The imported workbook lives in PostgreSQL (migration 206): two tables only the import command writes. */
export function createPgHistoryRepository(pool: pg.Pool): HistoryRepository {
  return {
    async replaceAll(history, source) {
      await withTransaction(pool, async (client) => {
        // The receipts go with their months (ON DELETE CASCADE). Any failure below rolls the delete back too.
        await client.query('DELETE FROM history_months');
        for (const month of history.months) {
          const { rows } = await client.query<{ id: string }>(
            `INSERT INTO history_months (period, sheet_name, labels, money_first, receipt_count, column_totals, source_file, imported_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
            [month.period, month.sheetName, month.labels, month.moneyFirst, month.receipts.length, month.columnTotals, source.fileName, source.importedAt],
          );
          await client.query(
            `INSERT INTO history_receipts (month_id, sheet_row, cells, receipt_number, receipt_date, name, dni, total)
             SELECT $1::bigint, r.sheet_row, r.cells, r.receipt_number, r.receipt_date, r.name, r.dni, r.total
             FROM jsonb_to_recordset($2::jsonb) AS r(sheet_row int, cells jsonb, receipt_number text, receipt_date date, name text, dni text, total numeric)`,
            [rows[0]!.id, JSON.stringify(receiptRecords(month))],
          );
        }
      });
    },

    async listMonths() {
      const { rows } = await pool.query<MonthRow>(`SELECT ${MONTH_COLUMNS} FROM history_months m ORDER BY m.period`);
      return rows.map(toMonth);
    },

    async getMonth(period) {
      const found = await pool.query<MonthRow>(`SELECT ${MONTH_COLUMNS} FROM history_months m WHERE m.period = $1`, [period]);
      if (found.rows.length === 0) return undefined;
      const { rows } = await pool.query<RowRecord>(
        `SELECT ${ROW_COLUMNS} FROM history_receipts r JOIN history_months m ON m.id = r.month_id WHERE m.period = $1 ORDER BY r.sheet_row`,
        [period],
      );
      return { month: toMonth(found.rows[0]!), rows };
    },

    async search(query, limit) {
      const where = query.kind === 'name'
        ? `lower(r.name) LIKE '%' || lower($1) || '%' ESCAPE '\\'`
        : `(r.receipt_number = $1 OR replace(replace(r.dni, '.', ''), ' ', '') LIKE '%' || $1 || '%' ESCAPE '\\')`;
      const parameter = query.kind === 'name' ? escapeLike(query.text) : escapeLike(query.digits);
      const { rows } = await pool.query<RowRecord & { period: string; sheetName: string }>(
        `SELECT m.period, m.sheet_name AS "sheetName", ${ROW_COLUMNS}
         FROM history_receipts r JOIN history_months m ON m.id = r.month_id
         WHERE ${where} ORDER BY m.period, r.sheet_row LIMIT $2`,
        [parameter, limit],
      );
      return rows satisfies HistorySearchHit[];
    },
  };
}
