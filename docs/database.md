# Database (PostgreSQL with pgvector)

PostgreSQL holds face recognition (`face_profiles`), the entrance log (`access_entries`: member id, result, reason code, method `dni` or `face`, time and the staff user id; never a DNI or a name) and the receipt counter (`receipt_counter`, not used by any module yet). Every module's data now lives here too (`postgres-migration-plan.md`); only the seed files stay JSON. The user accounts (`users`) and the login sessions (`sessions`, which keeps only the SHA-256 of each token) came last: the first start with an empty `users` table imports `backend/data/users.json` when it exists, and otherwise creates the demo accounts. The demo accounts have a known password, so a real installation must replace them. The database is **required**: without `DATABASE_URL` the server refuses to start and prints one line saying how to set it.

Requires Docker Desktop (Docker Compose v2).

## Start and stop

```sh
docker compose up -d        # starts the db service (image pgvector/pgvector:0.8.1-pg17)
docker compose ps           # wait until STATUS says "healthy"
docker compose down         # stops it, keeps the data
docker compose down -v      # stops it and deletes the data volume
```

The port is published on `127.0.0.1:5432` only.

## Development credentials

These are public defaults for development. Never use them anywhere real. Override them with environment variables before the first `docker compose up` (`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT`).

| Variable | Value |
| --- | --- |
| `DATABASE_URL` (backend, development) | `postgres://club:club_dev_password@127.0.0.1:5432/club_socios` |
| `TEST_DATABASE_URL` (backend tests) | `postgres://club:club_dev_password@127.0.0.1:5432/club_socios_test` |

The tests use their own database, `club_socios_test`, which they empty and recreate. Never point `TEST_DATABASE_URL` at development data. The test database is created by `docker/postgres-init/01-create-test-database.sql`, which Docker runs only when the data volume is first created. On an older volume, create it by hand:

```sh
docker compose exec db psql -U club -d club_socios -c "CREATE DATABASE club_socios_test"
```

The easiest way: copy `backend/.env.example` to `backend/.env` (git ignores it). The `start`, `migrate`, `import-json` and `seed` scripts load it with Node's `--env-file-if-exists`, and a variable already set in the shell wins over the file. The backend itself reads only `process.env`; running `node dist/server.js` directly does not load the file. Without a `.env`, set the variables in the shell:

```sh
# bash
export DATABASE_URL=postgres://club:club_dev_password@127.0.0.1:5432/club_socios
# PowerShell
$env:DATABASE_URL = "postgres://club:club_dev_password@127.0.0.1:5432/club_socios"
```

## Migrations

SQL files live in `backend/src/database/migrations`, named `NNN_description.sql`. Each file runs once, in numeric order, inside its own transaction, and is recorded in the `schema_migrations` table. A failing file is rolled back and stops the run. Never edit a migration that was already applied; add a new file.

```sh
pnpm --filter @club-socios/backend migrate     # needs DATABASE_URL
```

The server applies pending migrations before it listens. If the database is down or a migration fails, the server does not start: it prints one line without credentials and exits. The `migrate` script fails loudly too. The pool waits at most 5 s to connect and cancels any statement after 10 s.

Migration numbers are reserved per owner so parallel work never collides: shared foundations `004`-`099`, Manu `100`-`199`, Joaquín `200`-`299`.

## When the test database makes Docker slow

Until 2026-12-12 the test helpers used `TRUNCATE` before every test, which left millions of files in `club_socios_test` and made PostgreSQL's checkpoints last hours. The helpers no longer do that, but a test database used before then keeps its old files. With no tests running, recreate it once; it holds only what the tests generate:

```sh
docker compose exec db psql -U club -d club_socios -c "DROP DATABASE club_socios_test"
docker compose exec db psql -U club -d club_socios -c "CREATE DATABASE club_socios_test"
```

The first command can take several minutes. Never run it on `club_socios`, which holds the development data.

## Importing the JSON files

```sh
pnpm --filter @club-socios/backend import-json -- --dry-run   # counts only, writes nothing
pnpm --filter @club-socios/backend import-json
```

It runs the migrations, then one importer per migrated store inside a single transaction, and prints `read / inserted / skipped` per store. It is idempotent, has a 120 s statement timeout, and never deletes or rewrites the JSON files.

## Tests

```sh
export TEST_DATABASE_URL=postgres://club:club_dev_password@127.0.0.1:5432/club_socios_test
pnpm --filter @club-socios/backend test
```

`backend/vitest.config.ts` defaults `TEST_DATABASE_URL` to the local Docker test database above, so `pnpm --filter @club-socios/backend test` needs `docker compose up -d` and nothing else. Set the variable to use another database; set it to an empty string to run without PostgreSQL: the suites in `tests/database` are then skipped with a message naming the variable, and the suites that require PostgreSQL (`tests/postgres`, and the migrated stores' tests) fail with the same message instead of skipping. The tests in `backend/tests/database` run one file at a time because they share the test database; the suites that use the isolated-schema helpers (`backend/tests/helpers/postgres.ts`) run in parallel.

## Backups

The daily backup (RNF-03) also dumps this database with `pg_dump -Fc` when `DATABASE_URL` is set, and saves it as `database.dump` in the same dated folder as the JSON files. It runs `pg_dump` through `PG_DUMP_COMMAND`, `docker compose exec` on the `db` service, or a `pg_dump` on the `PATH`, in that order. The dump holds the face descriptors and the entrance log: protect the backup drive. How it works, how to restore it and a restore rehearsal: `docs/backup-restore.md`.

`backend/tests/database/backup-dump.test.ts` dumps the test database for real, and skips itself if no dump command can run.
