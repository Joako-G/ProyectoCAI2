import type pg from 'pg';
import { withTransaction, type Queryable } from '../../database/transaction.js';
import type { CampSeasonRepository } from './camp-season.repository.js';
import { DEFAULT_CAMP_SEASON, type CampSeason } from './camp-season.types.js';

const COLUMNS = 'start_date, end_date, rates, discounts';
const PLACEHOLDERS = '$1, $2, $3, $4';

// Dates are read back as text, so no time zone can move them a day.
const SELECT = `SELECT to_char(start_date, 'YYYY-MM-DD') AS "startDate", to_char(end_date, 'YYYY-MM-DD') AS "endDate", rates, discounts
  FROM camp_season`;

// jsonb does not keep the order of the keys, and the audit compares the stored lists with the new ones.
const toSeason = ({ startDate, endDate, rates, discounts }: CampSeason): CampSeason => ({
  startDate,
  endDate,
  rates: rates.map(({ id, name, price, unit, days }) => ({ id, name, price, unit, ...(days !== undefined && { days }) })),
  discounts: discounts.map(({ id, name, kind, value, condition }) => ({ id, name, kind, value, condition })),
});

const values = ({ startDate, endDate, rates, discounts }: CampSeason) => [startDate, endDate, JSON.stringify(rates), JSON.stringify(discounts)];

async function lockedRead(client: Queryable): Promise<CampSeason> {
  // Make sure the row exists so FOR UPDATE has something to lock; a failed write rolls the row back too.
  await client.query(`INSERT INTO camp_season (${COLUMNS}) VALUES (${PLACEHOLDERS}) ON CONFLICT DO NOTHING`, values(DEFAULT_CAMP_SEASON));
  const { rows } = await client.query<CampSeason>(`${SELECT} FOR UPDATE`);
  return toSeason(rows[0]!);
}

/** The current season lives in PostgreSQL as one row (migrations 209 and 214); an absent row reads as the default season. */
export function createPgCampSeasonRepository(pool: pg.Pool): CampSeasonRepository {
  return {
    async read() {
      const { rows } = await pool.query<CampSeason>(SELECT);
      return rows[0] ? toSeason(rows[0]) : structuredClone(DEFAULT_CAMP_SEASON);
    },
    replace: (season) =>
      withTransaction(pool, async (client) => {
        const previous = await lockedRead(client);
        await client.query(`UPDATE camp_season SET (${COLUMNS}) = (${PLACEHOLDERS})`, values(season));
        return previous;
      }),
  };
}
