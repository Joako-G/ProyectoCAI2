import pg from 'pg';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe } from 'vitest';
import { runMigrations } from '../../src/database/migrate.js';

/**
 * Helpers for suites that REQUIRE PostgreSQL (repositories, importer, services over a migrated store).
 *
 * - Each test FILE gets its own schema inside `TEST_DATABASE_URL`, so files keep running in parallel.
 * - Tables are emptied between tests with `truncateAll`.
 * - Unlike `tests/database/helpers.ts` (which skips), these suites FAIL when `TEST_DATABASE_URL` is unset.
 *
 * Opt in from a suite with `usePostgres()` (or `describeRepositoryContract` for repository contracts).
 */

const MISSING_URL_MESSAGE =
  'TEST_DATABASE_URL is not set. This suite needs PostgreSQL: run `docker compose up -d`, then see docs/database.md. ' +
  'The backend test script sets the local Docker test database by default.';

export function postgresTestUrl(): string {
  const url = process.env.TEST_DATABASE_URL?.trim();
  if (!url) throw new Error(MISSING_URL_MESSAGE);
  return url;
}

/** Tables that survive `truncateAll`: the migration log is never emptied and the receipt counter is reset instead. */
const KEPT_TABLES = ['schema_migrations', 'receipt_counter'];

/** Empties every table of the pool's schema (the migration log excepted) and puts the receipt counter back to 0. */
export async function truncateAll(pool: pg.Pool): Promise<void> {
  const tables = await pool.query<{ tablename: string }>(
    'SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND NOT (tablename = ANY($1::text[]))',
    [KEPT_TABLES],
  );
  if (tables.rows.length > 0) {
    const names = tables.rows.map((row) => `"${row.tablename.replaceAll('"', '""')}"`).join(', ');
    await pool.query(`TRUNCATE ${names} RESTART IDENTITY CASCADE`);
  }
  const counter = await pool.query("SELECT 1 FROM pg_tables WHERE schemaname = current_schema() AND tablename = 'receipt_counter'");
  if (counter.rowCount) await pool.query('UPDATE receipt_counter SET last_number = 0');
}

const EXTENSION_LOCK_ID = 7_251_002;

// pgvector must live in `public`, where every isolated schema can see it through its search_path. Parallel files
// share this one-time step, so it runs under an advisory lock.
async function ensureVectorExtension(url: string): Promise<void> {
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  try {
    await admin.query('SELECT pg_advisory_lock($1)', [EXTENSION_LOCK_ID]);
    await admin.query('CREATE EXTENSION IF NOT EXISTS vector SCHEMA public');
  } finally {
    await admin.query('SELECT pg_advisory_unlock($1)', [EXTENSION_LOCK_ID]).catch(() => undefined);
    await admin.end();
  }
}

export interface PostgresSuite {
  /** The pool of this test file's schema. Only valid inside a test or hook (it is created in `beforeAll`). */
  readonly pool: pg.Pool;
  readonly schema: string;
}

/**
 * Registers the hooks of one PostgreSQL-backed suite: create an isolated schema and migrate it (`beforeAll`),
 * `truncateAll` before each test, drop the schema and end the pool (`afterAll`). Call it inside a `describe`
 * (or at the top of a test file).
 */
export function usePostgres(): PostgresSuite {
  const schema = `t_${randomBytes(6).toString('hex')}`;
  let pool: pg.Pool | undefined;
  let url = '';

  beforeAll(async () => {
    url = postgresTestUrl();
    await ensureVectorExtension(url);
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
    } finally {
      await admin.end();
    }
    pool = new pg.Pool({ connectionString: url, max: 8, options: `-c search_path="${schema}",public` });
    await runMigrations(pool);
  }, 60_000);

  beforeEach(async () => {
    if (pool) await truncateAll(pool);
  });

  afterAll(async () => {
    await pool?.end();
    if (!url) return;
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    try {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await admin.end();
    }
  }, 60_000);

  return {
    schema,
    get pool() {
      if (!pool) throw new Error('The PostgreSQL test pool is only available inside tests and hooks.');
      return pool;
    },
  };
}

// The pool `sharedPool()` hands out: one per test file (module state is per file), closed after the file's last test.
let shared: { pool: pg.Pool; schema: string; url: string } | undefined;
let sharedStarting: Promise<pg.Pool> | undefined;

afterAll(async () => {
  const current = shared;
  shared = undefined;
  sharedStarting = undefined;
  if (!current) return;
  await current.pool.end();
  const admin = new pg.Client({ connectionString: current.url });
  await admin.connect();
  try {
    await admin.query(`DROP SCHEMA IF EXISTS "${current.schema}" CASCADE`);
  } finally {
    await admin.end();
  }
}, 60_000);

/**
 * A migrated pool in a schema of its own, created on first use and shared by everything the test file builds, for the
 * helpers that create a service with its repositories inside a test (`createTestContext`). Unlike `usePostgres` it
 * registers no per-test hooks, so a helper empties only the tables of the store it builds: `resetTables(pool, 'members')`.
 */
export function sharedPool(): Promise<pg.Pool> {
  sharedStarting ??= (async () => {
    const url = postgresTestUrl();
    await ensureVectorExtension(url);
    const schema = `t_${randomBytes(6).toString('hex')}`;
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
    } finally {
      await admin.end();
    }
    const pool = new pg.Pool({ connectionString: url, max: 8, options: `-c search_path="${schema}",public` });
    await runMigrations(pool);
    shared = { pool, schema, url };
    return pool;
  })();
  return sharedStarting;
}

/** Empties the named tables of `pool` (a new store starts empty, as a new temporary file did). */
export async function resetTables(pool: pg.Pool, ...tables: string[]): Promise<void> {
  await pool.query(`TRUNCATE ${tables.map((table) => `"${table.replaceAll('"', '""')}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

/**
 * The contract-test pattern. A repository contract is a function that registers `it` blocks against any implementation
 * (`pricingConfigContract(repository)`); this runs it against the PostgreSQL implementation, with a fresh repository
 * per test over the emptied schema:
 *
 *   describeRepositoryContract('pg pricing config', (pool) => createPgPricingConfigRepository(pool), pricingConfigContract);
 */
export function describeRepositoryContract<R>(name: string, makeRepository: (pool: pg.Pool) => R, contract: (repository: () => R) => void): void {
  describe(name, () => {
    const db = usePostgres();
    let repository: R;
    beforeEach(() => {
      repository = makeRepository(db.pool);
    });
    contract(() => repository);
  });
}
