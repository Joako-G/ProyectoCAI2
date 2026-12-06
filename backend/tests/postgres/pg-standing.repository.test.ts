import { describe, expect, it } from 'vitest';
import { createPgStandingRepository } from '../../src/modules/standings/pg-standing.repository.js';
import { change, standingContract, stored } from '../standings/standing.contract.js';
import { describeRepositoryContract, usePostgres } from '../helpers/postgres.js';

describeRepositoryContract('pg standings', (pool) => createPgStandingRepository(pool), standingContract);

describe('PostgreSQL standings tables', () => {
  const db = usePostgres();

  it('refuses a row with an unknown standing', async () => {
    await expect(db.pool.query("INSERT INTO member_standings (member_id, standing, since, due_months) VALUES ('m1', 'late', '2026-10-01', 0)")).rejects.toThrow();
  });

  it('refuses negative due months', async () => {
    await expect(db.pool.query("INSERT INTO member_standings (member_id, standing, since, due_months) VALUES ('m1', 'debtor', '2026-10-01', -1)")).rejects.toThrow();
  });

  it('refuses a history entry with an unknown standing', async () => {
    await expect(db.pool.query("INSERT INTO standing_history (member_id, to_standing, changed_on, recorded_at) VALUES ('m1', 'late', '2026-10-01', now())")).rejects.toThrow();
  });

  it('holds at most one run row', async () => {
    const insert = () => db.pool.query("INSERT INTO standing_run (evaluated_at) VALUES ('2026-11-05T15:00:00Z')");
    await insert();
    await expect(insert()).rejects.toThrow();
  });

  it('reads club dates as the same calendar day whatever the server time zone', async () => {
    const repository = createPgStandingRepository(db.pool);
    await repository.apply(() => ({ evaluatedAt: null, members: { m1: stored({ since: '2026-01-01', lastPaymentOn: '2026-12-31' }) }, history: [change({ on: '2026-03-01' })] }));
    const data = await repository.read();
    expect(data.members.m1).toMatchObject({ since: '2026-01-01', lastPaymentOn: '2026-12-31' });
    expect(data.history[0]!.on).toBe('2026-03-01');
  });
});
