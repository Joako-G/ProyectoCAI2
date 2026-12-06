# PostgreSQL migration — Manu's modules

## Objective
Move Manu's eight JSON stores to PostgreSQL (RNF-04), following `docs/postgres-migration-plan.md`. Joaquín's stores (members, memberships, disciplines, audit, expenses) stay in JSON for him to migrate.

## Decided
- 2026-12-05, user: migrate Manu's modules now; leave the rest to Joaquín. The plan's recommendations apply as the working decisions (the user did not ask to wait for Joaquín's agreement):
  - No JSON fallback for migrated stores: PostgreSQL is required. Without `DATABASE_URL` the backend refuses to start with a clear message.
  - Migration files: shared foundations `004`–`099`, Manu `100`–`199`, Joaquín `200`–`299`. Applied files are never edited.
  - One shared `withTransaction(pool, fn)` and the shared pool, injected into repositories.
  - One gap-free receipt counter row shared by payments, trial classes and rentals, taken inside the insert's transaction; it replaces the in-process receipt series lock. The importer sets it to the highest imported number.
  - Repositories get intent methods instead of the whole-file `mutate`; the atomic check-then-write rules move into SQL transactions and constraints.
  - Tests for migrated stores run against PostgreSQL (`TEST_DATABASE_URL`); running the backend tests needs the Docker database.
  - One importer script reads the JSON files with the existing shape checks, inserts idempotently, sets the receipt counter, compares counts, and never deletes the JSON.
  - No foreign keys to Joaquín's tables yet; types: `uuid`/`text` ids as today, money as `integer`, `date` club dates, `timestamptz` instants, `YYYY-MM` periods as `text` with a CHECK.
  - Each store switches at once with its data imported; never written to JSON and PostgreSQL at the same time.
  - Users and sessions are out of scope.

## Constraints
- TDD: ON (`odd/tasks/payments.md`). Runner: Vitest per package, plain `pnpm --filter <package> test`.
- Local database: Docker Compose service `db` (`docs/database.md`); `club_socios` and `club_socios_test` exist.
- Delivery: work-unit commits on `manu`; push and PR are the user's decision. Coordinate with Joaquín on `server.ts`, `backup.sources.ts` and the migrations folder.

## Tasks
- [x] T1 — Foundations: `withTransaction`, PostgreSQL required at startup, the receipt counter migration and repository, the importer skeleton, the PostgreSQL test helpers (contract tests, isolation). Route: delegated direct writer.
- [x] T2 — Pricing config to PostgreSQL. Route: delegated direct writer.
- [x] T3 — Deregistrations and activity pauses to PostgreSQL. Route: delegated direct writer.
- [x] T4 — Payments to PostgreSQL (intent methods, receipt counter and paid-concept checks in one transaction, re-registration close in the same transaction). Route: delegated direct writer.
- [x] T5 — Trial classes to PostgreSQL. Route: delegated direct writer.
- [x] T6 — Rentals to PostgreSQL. Route: delegated direct writer.
- [x] T7 — Standings and cash count to PostgreSQL. Route: delegated direct writer.
- [x] T8 — Cleanup: backup sources, docs, import the local data and verify counts. Route: inline or delegated.

## Progress
- 2026-12-05: `manu` fast-forwarded to `main` (`727cefd`). Docker Desktop started; `db` healthy with `club_socios` and `club_socios_test`. Feature document created.

- 2026-12-05: T1 done (route: delegated direct writer), commit `01a02dc` `feat(database): add transactions, the receipt counter, the JSON importer and PostgreSQL test helpers`.
  - RED: new suites failed on missing modules (`transaction`, `receipt-counter`, `importer`, `startup`); `requireDatabaseUrl` tests failed.
  - GREEN: `withTransaction(pool, fn)` and `Queryable`; startup requires `DATABASE_URL` and runs migrations before listening (`prepareDatabase` replaces `faces.startup.ts`); migration `004_create_receipt_counter.sql` with `next`/`ensureAtLeast`; importer runner with `StoreImporter` and `pnpm --filter @club-socios/backend import-json [-- --dry-run]`; `tests/helpers/postgres.ts` (`usePostgres` with a schema per test file, `truncateAll`, `describeRepositoryContract`); `vitest.config.ts` defaults `TEST_DATABASE_URL` to the documented dev credentials.
  - Writer checks: typecheck clean; backend 2074 tests plus `tests/database` 24 (now running, not skipped); migration 004 applied to `club_socios`; importer dry run works.
  - Parent spot check: `tests/postgres tests/config` 59/59; `tests/database` 24/24.

- 2026-12-05: T2 done (route: delegated direct writer), commit `913bd61` `feat(payments): keep the pricing configuration in PostgreSQL`. RED: the PG repository and importer suites failed on missing modules. GREEN: migration 100 (singleton row, JSONB parts, threshold CHECK >= 1); `PgPricingConfigRepository` (`mutate` in a transaction with `FOR UPDATE`); shared `pricing-config.shape.ts`; importer; removed from backup sources.
- 2026-12-05: T3 done (same writer), commit `30624ee` `feat(payments): keep deregistrations and months without activity in PostgreSQL`. RED: PG repository and importer suites failed on missing modules. GREEN: migrations 101 (partial unique open record per member) and 102 (unique member, discipline, period); `ON CONFLICT DO NOTHING` inserts; dates read as text; contracts run against JSON and PG; 8 concurrent opens give one record; importers; removed from backup sources.
- Writer checks: typecheck clean; backend 2143 tests plus `tests/database` 24; migrations 100–102 applied to the dev DB; dry-run import: pricing 0 (no local file, defaults), deregistrations 3, activity pauses 0.
- Parent spot check: `tests/postgres`, deregistration service and pricing API 99/99.
- For T4: `openIfAbsent`/`close` take the pool, not a transaction client; the re-registration close must join the payment insert's transaction.

- 2026-12-05: T4 done (route: delegated direct writer), commit `e558161` `feat(payments): keep payments in PostgreSQL with receipt numbers from the shared counter`.
  - RED: new suites failed on missing modules (`pg-payment.repository`, `payments.importer`, `payment.shape`, `counter-receipt-series`). Mutation check: without the per-member lock, 3 concurrency tests failed.
  - GREEN: migration 103 (`lines`, `registration`, `annulment` as JSONB; unique receipt number; request id unique while not annulled); `PaymentRepository { list, inTransaction }` with a per-member advisory lock, receipt number from the counter taken last, the re-registration close in the same transaction; trial classes and rentals take numbers through `createCounterReceiptSeries(pool)` until T5/T6; importer preserves receipt numbers and raises the counter over payments, trial classes and rentals; `json-payment.repository.ts` removed; payments removed from backup sources.
  - Writer checks: typecheck clean; backend 2185 tests plus `tests/database` 24; migration 103 applied; dry-run import: payments 12.
  - Parent spot check: `tests/postgres tests/payments` 534/534.
  - For T5/T6: take `receiptCounter.next(client)` inside their own transaction, then delete `counter-receipt-series.ts` and `shared/receipt-series.ts`.

- 2026-12-05: T5 done (route: delegated direct writer), commit `a16feb0` `feat(trialclasses): keep trial classes in PostgreSQL`. RED: repository, importer and concurrency suites failed on missing modules; without the per-(dni, discipline) lock 3 concurrency tests failed. GREEN: migration 104; unit of work with the lock, receipt number last; JSON repository removed; importer; out of backup sources.
- 2026-12-05: T6 done (same writer), commit `6ea121f` `feat(rentals): keep rentals in PostgreSQL`. RED: repository, importer and concurrency suites failed on missing modules. GREEN: migration 105 (four tables with foreign keys among them, unique folded space name, one active agreement per pair, one live charge per tenant/space/month, live request id); 23505 mapped to the old 409 messages; receipt number last; JSON repository, `counter-receipt-series.ts` and `shared/receipt-series.ts` removed; each receipt importer raises the counter over its own file (tested: ends at the max of all three).
- Writer checks: typecheck clean; backend 2230 tests plus `tests/database` 24; migrations 104–105 applied; dry-run import: pricing 0, deregistrations 3, activity pauses 0, payments 12, trial classes 1, rentals 4.
- Parent spot check: `tests/postgres tests/trialclasses tests/rentals tests/reports tests/cashcount` 493/493.

- 2026-12-05: T7 done (route: delegated direct writer), commit `4b9fa43` `feat(standings): keep standings with their history and cash counts in PostgreSQL`. RED: six PG suites failed on missing modules; without the apply lock the 3 standing concurrency tests failed. GREEN: migrations 106 (member standings, history, run) and 107 (cash counts, money as bigint); standing `apply` under an advisory lock, history only appended; `insertIfDayOpen` with `ON CONFLICT` and the old 409; JSON repositories removed; out of backup sources. Writer checks: backend 2277 plus `tests/database` 24 (after dropping 7 leaked test schemas).
- 2026-12-05: T8 done (route: inline).
  - Real import into `club_socios`: pricing 0, deregistrations 3, activity pauses 0, payments 12, trial classes 1, rentals 4, standings 18, cash counts 2. Database counts match; receipt counter 14 = max(payments 12, trial class 13, rental 14). A second run inserted nothing.
  - App on PostgreSQL (`backend-db`): member history, debtors (3), trial classes, rental charges and today's Arqueo read from the database; "Actualizar ahora" 200; a test trial class charge got receipt 15.
  - The backend warned that a transaction connection ran queries in parallel (standings read); fixed inline in `fix(standings): read the standing snapshot one query at a time`. No warning after restart.
  - Full backend 2277/2277 plus `tests/database` 24/24; typecheck clean.
  - `backup.sources.ts` now lists only Joaquín's stores and users; the DB dump covers Manu's.
- Left for later: the JSON files stay on disk (the importer reads them); `paths.ts` keeps their paths. A test trial class (DNI 40111223, receipt 15) exists in the local database.

## Next step
Feature complete on `manu`. Push and PR are the user's decision. Joaquín migrates his stores with the same foundations.
