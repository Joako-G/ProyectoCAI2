import { describe, expect, it } from 'vitest';
import { resetTables, truncateAll, usePostgres } from '../helpers/postgres.js';

describe('emptying the tables between tests', () => {
  const db = usePostgres();

  const addUser = async (id: string) => {
    const { rows } = await db.pool.query<{ seq: string }>(
      "INSERT INTO users (id, name, email, password_hash, role, active) VALUES ($1, 'Ana', $1 || '@club.test', 'x', 'secretary', true) RETURNING seq",
      [id],
    );
    return Number(rows[0]!.seq);
  };
  const addSession = (userId: string) => db.pool.query("INSERT INTO sessions (token_hash, user_id) VALUES (repeat('a', 64), $1)", [userId]);
  const count = async (table: string) => Number((await db.pool.query(`SELECT count(*) AS total FROM ${table}`)).rows[0].total);
  // The file each table, index and sequence of the schema is stored in. TRUNCATE gives every one of them a new file.
  const files = async () => (await db.pool.query(
    "SELECT relname, relfilenode FROM pg_class WHERE relnamespace = current_schema()::regnamespace AND relkind IN ('r', 'i', 'S') ORDER BY relname",
  )).rows;

  it.each([
    ['truncateAll', () => truncateAll(db.pool)],
    ['resetTables', () => resetTables(db.pool, 'users')],
  ])('%s empties the table and the ones that reference it, and restarts the numbering', async (_name, empty) => {
    expect(await addUser('u1')).toBe(1);
    await addSession('u1');
    await empty();
    expect([await count('users'), await count('sessions')]).toEqual([0, 0]);
    expect(await addUser('u2')).toBe(1);
  });

  it('empties rows that reference each other without a cascade', async () => {
    await db.pool.query('CREATE TABLE parent (id int PRIMARY KEY); CREATE TABLE child (parent_id int NOT NULL REFERENCES parent (id))');
    await db.pool.query('INSERT INTO parent VALUES (1); INSERT INTO child VALUES (1)');
    await resetTables(db.pool, 'parent');
    expect([await count('parent'), await count('child')]).toEqual([0, 0]);
  });

  it('creates no new files, which would pile up by the million over the test runs', async () => {
    await addUser('u1');
    const before = await files();
    await truncateAll(db.pool);
    await resetTables(db.pool, 'users');
    expect(await files()).toEqual(before);
  });
});
