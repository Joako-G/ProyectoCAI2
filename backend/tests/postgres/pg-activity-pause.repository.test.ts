import { describe, expect, it } from 'vitest';
import { createPgActivityPauseRepository } from '../../src/modules/payments/pg-activity-pause.repository.js';
import { activityPauseContract } from '../payments/activity-pause.contract.js';
import { usePostgres } from '../helpers/postgres.js';

describe('PostgreSQL activity pause repository', () => {
  const db = usePostgres();

  describe('contract', () => {
    activityPauseContract(() => createPgActivityPauseRepository(db.pool));
  });

  describe('the table', () => {
    const insert = (id: string, period = '2026-10') =>
      db.pool.query("INSERT INTO activity_pauses (id, member_id, discipline_id, period, marked_by, marked_at) VALUES ($1, 'm1', 'basket', $2, 'u', now())", [id, period]);

    it('refuses a second mark for one member, discipline and month, however it is written', async () => {
      await insert('a');
      await expect(insert('b')).rejects.toThrow();
    });

    it('refuses a month that is not YYYY-MM', async () => {
      await expect(insert('a', '2026-1')).rejects.toThrow();
    });

    it('does not mistake a repeated id for a repeated mark: that is an error, not "already marked"', async () => {
      await createPgActivityPauseRepository(db.pool).addIfAbsent({ id: 'same', memberId: 'm1', disciplineId: 'basket', period: '2026-10', markedBy: 'u', markedAt: '2026-10-05T15:00:00.000Z' });
      await expect(
        createPgActivityPauseRepository(db.pool).addIfAbsent({ id: 'same', memberId: 'm2', disciplineId: 'basket', period: '2026-10', markedBy: 'u', markedAt: '2026-10-05T15:00:00.000Z' }),
      ).rejects.toThrow();
      expect((await db.pool.query('SELECT 1 FROM activity_pauses')).rowCount).toBe(1);
    });
  });
});
