import { describe, expect, it } from 'vitest';
import { createPgCampSeasonRepository } from '../../src/modules/camp/pg-camp-season.repository.js';
import { DEFAULT_CAMP_SEASON, type CampSeason } from '../../src/modules/camp/camp-season.types.js';
import { usePostgres } from '../helpers/postgres.js';

const SEASON: CampSeason = {
  startDate: '2026-12-21',
  endDate: '2027-02-28',
  rates: [
    { id: 'day', name: 'Día suelto', price: 15_000, unit: 'daily' },
    { id: 'ten', name: 'Diez días', price: 90_000, unit: 'days', days: 10 },
  ],
  discounts: [],
};

describe('PostgreSQL camp season repository', () => {
  const db = usePostgres();
  const repository = () => createPgCampSeasonRepository(db.pool);
  const storedRows = async () => (await db.pool.query('SELECT 1 FROM camp_season')).rowCount;

  it('answers the default season when nothing is stored, without storing it', async () => {
    expect(await repository().read()).toEqual(DEFAULT_CAMP_SEASON);
    expect(await storedRows()).toBe(0);
  });

  it('replaces the season and answers the one it replaced, keeping a single row', async () => {
    expect(await repository().replace(SEASON)).toEqual(DEFAULT_CAMP_SEASON);
    // The same text as well: the audit compares the stored lists with the new ones, and jsonb reorders the keys.
    expect(JSON.stringify(await repository().replace(DEFAULT_CAMP_SEASON))).toBe(JSON.stringify(SEASON));
    expect(await repository().read()).toEqual(DEFAULT_CAMP_SEASON);
    expect(await storedRows()).toBe(1);
  });

  it.each([
    ['an end that is not after the start', { endDate: SEASON.startDate }],
    ['no price at all', { rates: [] }],
  ])('refuses %s even without the validation', async (_label, override) => {
    await expect(repository().replace({ ...SEASON, ...override })).rejects.toThrow();
    expect(await storedRows()).toBe(0);
  });
});
