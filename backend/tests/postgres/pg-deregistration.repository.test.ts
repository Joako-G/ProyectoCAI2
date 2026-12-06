import { describe, expect, it } from 'vitest';
import { createPgDeregistrationRepository } from '../../src/modules/payments/pg-deregistration.repository.js';
import { deregistrationContract } from '../payments/deregistration.contract.js';
import { usePostgres } from '../helpers/postgres.js';

describe('PostgreSQL deregistration repository', () => {
  const db = usePostgres();

  describe('contract', () => {
    deregistrationContract(() => createPgDeregistrationRepository(db.pool));
  });

  describe('the table', () => {
    const insert = (memberId: string, closedOn: string | null, frozenThrough = '2026-10') =>
      db.pool.query(
        "INSERT INTO deregistrations (member_id, deregistered_on, frozen_through, recorded_at, closed_on) VALUES ($1, '2026-10-11', $2, now(), $3)",
        [memberId, frozenThrough, closedOn],
      );

    it('refuses a second open record for one member, however it is written', async () => {
      await insert('m-1', null);
      await expect(insert('m-1', null)).rejects.toThrow(/deregistrations_one_open_per_member|unique/i);
    });

    it('allows any number of closed records for one member next to one open record', async () => {
      await insert('m-1', '2026-02-02');
      await insert('m-1', '2026-04-02');
      await insert('m-1', null);
      expect((await db.pool.query('SELECT 1 FROM deregistrations')).rowCount).toBe(3);
    });

    it('refuses a frozen-through period that is not YYYY-MM', async () => {
      await expect(insert('m-1', null, '2026-1')).rejects.toThrow();
      await expect(insert('m-1', null, '2026-10-11')).rejects.toThrow();
    });
  });
});
