import { describe, expect, it } from 'vitest';
import { createPgUserRepository } from '../../src/modules/users/pg-user.repository.js';
import { createUserService } from '../../src/modules/users/user.service.js';
import type { DemoUser } from '../../src/modules/users/user.types.js';
import { noAudit } from '../audit/helpers.js';
import { usePostgres } from '../helpers/postgres.js';

const db = usePostgres();

const head = (id: string): DemoUser => ({ id, name: `Head ${id}`, email: `${id}@club.test`, passwordHash: 'salt:hash', role: 'head_secretary', active: true });
const ROUNDS = 12;

describe('the last active head secretary under concurrent changes', () => {
  it('survives two simultaneous demotions of the only two heads, in every round', async () => {
    const users = createPgUserRepository(db.pool);
    const service = createUserService(users, { audit: noAudit });
    for (let round = 0; round < ROUNDS; round += 1) {
      await db.pool.query('TRUNCATE users CASCADE');
      await users.insert(head('a'));
      await users.insert(head('b'));
      const results = await Promise.all([
        service.update('a', { role: 'secretary' }, 'actor'),
        service.update('b', { role: 'secretary' }, 'actor'),
      ]);
      expect(results.filter((result) => result.ok), `round ${round}`).toHaveLength(1);
      expect(results.filter((result) => !result.ok && result.failure === 'last-head-secretary'), `round ${round}`).toHaveLength(1);
      const { rows } = await db.pool.query("SELECT count(*)::int AS heads FROM users WHERE active AND role = 'head_secretary'");
      expect(rows[0].heads, `round ${round}`).toBe(1);
    }
  });

  it('survives a simultaneous deactivation and demotion, and two deactivations through the service', async () => {
    const users = createPgUserRepository(db.pool);
    const service = createUserService(users, { audit: noAudit });
    for (let round = 0; round < ROUNDS; round += 1) {
      await db.pool.query('TRUNCATE users CASCADE');
      await users.insert(head('a'));
      await users.insert(head('b'));
      const results = await Promise.all([service.deactivate('a', 'actor'), service.update('b', { active: false }, 'actor')]);
      expect(results.filter((result) => result.ok), `round ${round}`).toHaveLength(1);
      const { rows } = await db.pool.query("SELECT count(*)::int AS heads FROM users WHERE active AND role = 'head_secretary'");
      expect(rows[0].heads, `round ${round}`).toBe(1);
    }
  });

  it('lets only one of two simultaneous creations with the same email in another case succeed', async () => {
    const service = createUserService(createPgUserRepository(db.pool), { audit: noAudit });
    const body = { name: 'New Person', role: 'secretary', password: 'ValidPass123!' };
    const results = await Promise.all([
      service.create({ ...body, email: 'same@club.test' }, 'actor'),
      service.create({ ...body, email: 'SAME@club.test' }, 'actor'),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok && result.failure === 'duplicate-email')).toHaveLength(1);
  });
});
