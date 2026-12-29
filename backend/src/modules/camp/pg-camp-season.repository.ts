import type pg from 'pg';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import type { CampSeasonRepository } from './camp-season.repository.js';
import { DEFAULT_CAMP_SEASON, type CampSeason } from './camp-season.types.js';

const COLUMNS = `start_date, end_date, week_price, fortnight_price, month_price, member_discount_amount,
  agreement_discount_percent, cash_discount_amount`;

// Dates are read back as text, so no time zone can move them a day.
const SELECT = `SELECT to_char(start_date, 'YYYY-MM-DD') AS "startDate", to_char(end_date, 'YYYY-MM-DD') AS "endDate",
    week_price AS "weekPrice", fortnight_price AS "fortnightPrice", month_price AS "monthPrice", member_discount_amount AS "memberDiscountAmount",
    agreement_discount_percent AS "agreementDiscountPercent", cash_discount_amount AS "cashDiscountAmount"
  FROM camp_season`;

interface CampSeasonRow extends Omit<CampSeason, 'weekPrice' | 'fortnightPrice' | 'monthPrice' | 'memberDiscountAmount' | 'cashDiscountAmount'> {
  // bigint columns arrive as text.
  weekPrice: string;
  fortnightPrice: string;
  monthPrice: string;
  memberDiscountAmount: string;
  cashDiscountAmount: string;
}

const toSeason = (row: CampSeasonRow): CampSeason => ({
  ...row,
  weekPrice: Number(row.weekPrice),
  fortnightPrice: Number(row.fortnightPrice),
  monthPrice: Number(row.monthPrice),
  memberDiscountAmount: Number(row.memberDiscountAmount),
  cashDiscountAmount: Number(row.cashDiscountAmount),
});

const values = (season: CampSeason) => [
  season.startDate,
  season.endDate,
  season.weekPrice,
  season.fortnightPrice,
  season.monthPrice,
  season.memberDiscountAmount,
  season.agreementDiscountPercent,
  season.cashDiscountAmount,
];

const PLACEHOLDERS = '$1, $2, $3, $4, $5, $6, $7, $8';

async function lockedRead(client: Queryable): Promise<CampSeason> {
  // Make sure the row exists so FOR UPDATE has something to lock; a failed write rolls the row back too.
  await client.query(`INSERT INTO camp_season (${COLUMNS}) VALUES (${PLACEHOLDERS}) ON CONFLICT DO NOTHING`, values(DEFAULT_CAMP_SEASON));
  const { rows } = await client.query<CampSeasonRow>(`${SELECT} FOR UPDATE`);
  return toSeason(rows[0]!);
}

/** The current season lives in PostgreSQL as one row (migrations 209 and 213); an absent row reads as the default season. */
export function createPgCampSeasonRepository(pool: pg.Pool): CampSeasonRepository {
  return {
    async read() {
      const { rows } = await pool.query<CampSeasonRow>(SELECT);
      return rows[0] ? toSeason(rows[0]) : { ...DEFAULT_CAMP_SEASON };
    },
    replace: (season) =>
      withTransaction(pool, async (client) => {
        const previous = await lockedRead(client);
        await client.query(`UPDATE camp_season SET (${COLUMNS}) = (${PLACEHOLDERS})`, values(season));
        return previous;
      }),
  };
}
