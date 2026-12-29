import { describe, expect, it } from 'vitest';
import { createPgCampSeasonRepository } from '../../src/modules/camp/pg-camp-season.repository.js';
import { DEFAULT_CAMP_SEASON } from '../../src/modules/camp/camp-season.types.js';
import { usePostgres } from '../helpers/postgres.js';

const SEASON = { ...DEFAULT_CAMP_SEASON, startDate: '2026-12-21', weekPrice: 80_000, monthPrice: 240_000 };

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
    expect(await repository().replace(DEFAULT_CAMP_SEASON)).toEqual(SEASON);
    expect(await repository().read()).toEqual(DEFAULT_CAMP_SEASON);
    expect(await storedRows()).toBe(1);
  });

  it.each([
    ['an end that is not after the start', { endDate: SEASON.startDate }],
    ['a price of zero', { monthPrice: 0 }],
    ['a discount as large as a price', { memberDiscountAmount: SEASON.weekPrice }],
    ['a percentage above 100', { agreementDiscountPercent: 101 }],
  ])('refuses %s even without the validation', async (_label, override) => {
    await expect(repository().replace({ ...SEASON, ...override })).rejects.toThrow();
    expect(await storedRows()).toBe(0);
  });
});
