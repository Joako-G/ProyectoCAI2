import type pg from 'pg';
import { ConflictError } from '../../shared/errors.js';
import type { CashCountRepository } from './cashcount.repository.js';
import { assertCashCount } from './cashcount.shape.js';
import type { CashCount, CashCountExpected } from './cashcount.types.js';

interface CashCountRow {
  id: string;
  businessDate: string;
  expected: CashCountExpected;
  countedCash: string;
  variance: string;
  varianceNote: string | null;
  closedBy: string;
  closedAt: Date;
}

// Dates leave the database as text so a club date never passes through a JavaScript Date and its time zone; the bigint
// money columns come back as text and are turned into numbers below (the shape check keeps them safe integers).
const COLUMNS = `id, business_date::text AS "businessDate", expected, counted_cash::text AS "countedCash", variance::text AS variance,
  variance_note AS "varianceNote", closed_by AS "closedBy", closed_at AS "closedAt"`;

// The note is left out (not undefined or null) so a close reads back exactly as the service built it. A stored row that
// fails the checks is refused before anyone reads it, like a wrong JSON file was.
function toCashCount({ varianceNote, closedAt, countedCash, variance, ...row }: CashCountRow): CashCount {
  return assertCashCount(
    { ...row, countedCash: Number(countedCash), variance: Number(variance), closedAt: closedAt.toISOString(), ...(varianceNote === null ? {} : { varianceNote }) },
    'in the database',
  );
}

/** The cash counts live in PostgreSQL (migration 107); the unique business date is what allows one close per day. */
export function createPgCashCountRepository(pool: pg.Pool): CashCountRepository {
  return {
    async list() {
      const { rows } = await pool.query<CashCountRow>(`SELECT ${COLUMNS} FROM cash_counts ORDER BY seq`);
      return rows.map(toCashCount);
    },
    async insertIfDayOpen(cashCount) {
      // One statement decides: a concurrent close of the same date waits for the first, then finds the date taken.
      const result = await pool.query(
        `INSERT INTO cash_counts (id, business_date, expected, counted_cash, variance, variance_note, closed_by, closed_at)
         VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8)
         ON CONFLICT (business_date) DO NOTHING`,
        [
          cashCount.id,
          cashCount.businessDate,
          JSON.stringify(cashCount.expected),
          cashCount.countedCash,
          cashCount.variance,
          cashCount.varianceNote ?? null,
          cashCount.closedBy,
          cashCount.closedAt,
        ],
      );
      if (!result.rowCount) throw new ConflictError(`The day ${cashCount.businessDate} is already closed`);
      return cashCount;
    },
  };
}
