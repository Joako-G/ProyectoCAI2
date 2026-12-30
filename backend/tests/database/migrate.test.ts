import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type pg from 'pg';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { listMigrationFiles, migrationsDirectory, runMigrations } from '../../src/database/migrate.js';
import { createTestPool, describeWithDatabase, resetDatabase } from './helpers.js';

async function migrationsFolder(files: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), 'migrations-'));
  for (const [name, sql] of Object.entries(files)) await writeFile(join(dir, name), sql);
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

describe('listMigrationFiles', () => {
  it('returns the numbered .sql files in order and ignores anything else', async () => {
    const folder = await migrationsFolder({ '010_last.sql': '', '002_second.sql': '', '001_first.sql': '', 'README.md': '', 'notes.sql': '' });
    try {
      expect(await listMigrationFiles(folder.dir)).toEqual(['001_first.sql', '002_second.sql', '010_last.sql']);
    } finally {
      await folder.cleanup();
    }
  });

  it('finds the real migrations, starting with the pgvector extension', async () => {
    const files = await listMigrationFiles(migrationsDirectory);
    expect(files[0]).toBe('001_enable_pgvector.sql');
  });
});

describeWithDatabase('runMigrations', () => {
  let pool: pg.Pool;

  beforeEach(async () => {
    pool ??= createTestPool();
    await resetDatabase(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('applies every migration once, in order, and records them', async () => {
    const applied = await runMigrations(pool);
    expect(applied[0]).toBe('001_enable_pgvector.sql');
    const recorded = await pool.query<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name');
    expect(recorded.rows.map((row) => row.name)).toEqual(applied);
    const extension = await pool.query("SELECT 1 FROM pg_extension WHERE extname = 'vector'");
    expect(extension.rowCount).toBe(1);
  });

  it('217 gives each discipline of a stored member the category they had, and leaves the stored categories without a discipline', async () => {
    const folder = await migrationsFolder({});
    try {
      for (const name of (await listMigrationFiles(migrationsDirectory)).filter((file) => file < '217')) {
        await copyFile(join(migrationsDirectory, name), join(folder.dir, name));
      }
      await runMigrations(pool, folder.dir);
      await pool.query(`INSERT INTO member_categories (id, name, name_key, min_age, max_age, sort_order, status)
        VALUES ('cat-1', 'Becados', 'becados', 5, 90, 0, 'active'), ('cat-2', 'Infantil', 'infantil', 3, 5, 1, 'active')`);
      await pool.query(`INSERT INTO members (id, member_number, first_name, last_name, dni, category, member_since, whatsapp, discipline_ids, status, created_at, updated_at)
        VALUES ('two', '0001', 'A', 'B', '1', 'Becados', '2020-01-01', '1', '{volley,basket}', 'active', now(), now()),
               ('none', '0002', 'A', 'B', '2', 'Infantil', '2020-01-01', '1', '{}', 'inactive', now(), now())`);

      expect((await runMigrations(pool))[0]).toBe('217_category_per_discipline.sql');

      const members = await pool.query('SELECT id, discipline_categories FROM members ORDER BY id DESC');
      expect(members.rows).toEqual([
        { id: 'two', discipline_categories: { volley: 'Becados', basket: 'Becados' } },
        { id: 'none', discipline_categories: {} },
      ]);
      const categories = await pool.query('SELECT name, discipline_id FROM member_categories ORDER BY id');
      expect(categories.rows).toEqual([{ name: 'Becados', discipline_id: null }, { name: 'Infantil', discipline_id: null }]);
    } finally {
      await folder.cleanup();
    }
  });

  it('applies nothing the second time', async () => {
    await runMigrations(pool);
    expect(await runMigrations(pool)).toEqual([]);
  });

  it('applies only the new files and keeps the order', async () => {
    const first = await migrationsFolder({ '001_one.sql': 'CREATE TABLE one (id integer);' });
    const second = await migrationsFolder({ '001_one.sql': 'CREATE TABLE one (id integer);', '002_two.sql': 'CREATE TABLE two (id integer);' });
    try {
      expect(await runMigrations(pool, first.dir)).toEqual(['001_one.sql']);
      expect(await runMigrations(pool, second.dir)).toEqual(['002_two.sql']);
    } finally {
      await first.cleanup();
      await second.cleanup();
    }
  });

  it('rolls a failing migration back completely, names it, and stops', async () => {
    const folder = await migrationsFolder({
      '001_ok.sql': 'CREATE TABLE ok (id integer);',
      '002_broken.sql': 'CREATE TABLE half (id integer); SELECT * FROM does_not_exist;',
      '003_never.sql': 'CREATE TABLE never (id integer);',
    });
    try {
      await expect(runMigrations(pool, folder.dir)).rejects.toThrow(/002_broken\.sql/);
      const tables = await pool.query<{ table_name: string }>("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
      const names = tables.rows.map((row) => row.table_name);
      expect(names).toContain('ok');
      expect(names).not.toContain('half');
      expect(names).not.toContain('never');
      const recorded = await pool.query<{ name: string }>('SELECT name FROM schema_migrations');
      expect(recorded.rows.map((row) => row.name)).toEqual(['001_ok.sql']);
    } finally {
      await folder.cleanup();
    }
  });

  it('applies each file once when two runs start together', async () => {
    const folder = await migrationsFolder({ '001_one.sql': 'CREATE TABLE one (id integer);' });
    try {
      const results = await Promise.all([runMigrations(pool, folder.dir), runMigrations(pool, folder.dir)]);
      expect(results.flat()).toEqual(['001_one.sql']);
    } finally {
      await folder.cleanup();
    }
  });
});
