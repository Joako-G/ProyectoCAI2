# PostgreSQL migration plan

Status: **proposal, to agree between Manu and Joaquín before either starts.** Requirement: RNF-04; the owners decided on 2026-11-25 to move every module to PostgreSQL (`team-handoff.md`). Today face profiles, the entrance log and the receipt counter are in PostgreSQL, which is now required (see [`database.md`](database.md)).

## Where we start

- 13 JSON stores, all created with `createJsonStore` and wired in `backend/src/server.ts`. Services depend on repository interfaces, so each store can be swapped in one place.
- Every JSON write is `mutate(change)`: it loads the whole file, runs a synchronous change and writes the whole file back. This does not map to SQL. Each repository moves to intent methods (for example `insertIfNew`, `annul`, `close`) that run in one transaction.
- The receipt series (formerly `backend/src/shared/receipt-series.ts`, deleted in T6) was an in-process lock plus the highest number over payments, trial classes and rental charges; the counter row replaces it (see Payments).
- Repository tests are JSON-only. Service and API tests build temporary JSON files in their helpers.
- PostgreSQL code to reuse: the pool (`database/pool.ts`), the migration runner (`database/migrate.ts`, numbered `NNN_name.sql`, one transaction per file, advisory lock), and the face and entry repositories (`faces/pg-face.repository.ts`, `access/pg-entry.repository.ts`).

## Stores and owners

| Store | Owner | Notes |
|---|---|---|
| `pricing-config.json` | Manu | Singleton; missing file means defaults. |
| `deregistrations.json` | Manu | One open record per member: partial unique index `WHERE closed_on IS NULL`. |
| `activity-pauses.json` | Manu | Unique (member, discipline, period). |
| `payments.json` | Manu | Largest. Lines as JSONB or a child table; unique receipt number; partial unique `request_id`; annulments kept. |
| `trial-classes.json` | Manu | Per-DNI, per-discipline limit checked in the same transaction as the insert. |
| `rentals.json` | Manu | Four tables (spaces, tenants, agreements, charges); partial unique (tenant, space, period) `WHERE` not annulled. |
| `standings.json` | Manu | Derived, but its history of changes cannot be regenerated: imported with the history. |
| `cashcounts.json` | Manu | Unique business date. |
| `members.json`, `memberships.json`, `disciplines.json` | Joaquín | Done (see "Members, memberships and disciplines" below). Read by Manu's modules through services. |
| `expenses.json` | Joaquín | Done (see "Expenses" below). |
| `audit.json` | Joaquín | Done (see "Audit log" below). |
| `users.json` (not a JSON store), sessions (in memory) | Manu | Done (see "Users and sessions" below). |

## Decisions to agree first (recommendation in each row)

| Decision | Recommendation |
|---|---|
| JSON as a fallback | **No.** PostgreSQL becomes required: without `DATABASE_URL` the backend refuses to start with a clear message. Keeping both doubles every repository and its tests. |
| Migration file numbers | **Reserved ranges per person**: Manu `100`–`199`, Joaquín `200`–`299`, shared foundations `004`–`099`. An applied file is never edited; a change is a new file. |
| Transactions | One shared `withTransaction(pool, fn)` helper and the shared pool, injected into repositories. |
| Receipt numbers | **One gap-free counter row** shared by payments, trial classes and rentals, taken with `UPDATE … RETURNING` inside the insert's transaction (a plain sequence can skip numbers on rollback; RF-14 asks for correlative receipts). It replaces the in-process lock. The importer sets it to the highest imported number, annulled included. |
| Tests | Repository contract tests run against PostgreSQL (`TEST_DATABASE_URL`). Service and API suites switch their helpers to PostgreSQL, truncate between tests and run without file parallelism. Running the backend tests then needs the Docker database. |
| Data import | One importer script (`backend/src/scripts/import-json.ts`): validates each file with the existing shape checks, inserts idempotently, sets the receipt counter, compares counts, and never deletes the JSON. Order: members, memberships and disciplines first, then Manu's stores. |
| Foreign keys | None across modules at first (like `face_profiles` and `access_entries`); add them once both sides are migrated. |
| Types | `uuid` or `text` ids as today, money as `integer` pesos, `date` for club dates, `timestamptz` for instants, `YYYY-MM` periods as `text` with a CHECK. |
| Switching a store | Each store moves at once, with its data imported in the same step. No store is written to JSON and PostgreSQL at the same time. |
| Backups | Each migrated store leaves `backup.sources.ts`; the database dump already covers it. Update `backup-restore.md`. |
| Users and sessions | Left out of the first migration; done on 2026-12-12. |

## Manu's order (one PR per step)

1. **Foundations** (done, see below): `withTransaction`, the receipt counter migration, the contract-test pattern, the importer skeleton, PostgreSQL required at startup.
2. **Pricing config**: small and read by everything; proves the pattern end to end.
3. **Deregistrations and activity pauses**: small, constraint-driven; payments depend on them.
4. **Payments**: intent methods instead of `mutate`, receipt number and paid-concept checks in one transaction, the re-registration close inside the same transaction.
5. **Trial classes**: the limit check and the receipt number in one transaction.
6. **Rentals**: four tables; also fixes the whole-file reads used by the audit labels and the revenue report.
7. **Standings, then cash count** (done, T7): standings regenerated after payments, with their history kept; cash count last, since it reads the reports.
8. **Cleanup**: backup sources, docs, remove the JSON wiring for the migrated stores.

## Foundations (done)

- **Transactions**: `withTransaction(pool, work)` in `database/transaction.ts` (BEGIN, COMMIT, ROLLBACK on error and rethrow, always releases). Repositories take a `Queryable` (`Pick<pg.PoolClient, 'query'>`; the pool and a transaction client both fit) and receive the transaction client from the service or the importer. Nesting is not supported: pass the outer client down.
- **Startup**: `server.ts` needs `DATABASE_URL` (`requireDatabaseUrl`) and runs the migrations before listening (`prepareDatabase`); either failure stops the server. `createApp` still takes injected repositories, so app tests need no database.
- **Receipt counter**: migration `004_create_receipt_counter.sql` and `receiptCounter.next(client)` / `receiptCounter.ensureAtLeast(client, n)` in `database/receipt-counter.ts`. Take the number inside the insert's transaction. Payments (T4), trial classes (T5) and rentals (T6) use it; the transition adapter and `shared/receipt-series.ts` are gone.
- **Importer**: `pnpm --filter @club-socios/backend import-json [-- --dry-run]` (`scripts/import-json.ts`). A store adds a `StoreImporter { store, run({ client, log }) -> { read, inserted, skipped } }` to `database/importers/index.ts`. All importers share one transaction; a dry run rolls it back.
- **Test helpers** (`backend/tests/helpers/postgres.ts`): `usePostgres()` gives the test file its own schema in `TEST_DATABASE_URL` (migrated, truncated between tests, dropped at the end), so files run in parallel; `truncateAll(pool)`; `describeRepositoryContract(name, makeRepository, contract)` runs a shared contract function against the PostgreSQL implementation. Put such suites under `backend/tests/postgres` or add their folder to the `test` script. Without `TEST_DATABASE_URL` they fail with a clear message (the default comes from `backend/vitest.config.ts`).
- **Running the tests**: `docker compose up -d`, then `pnpm --filter @club-socios/backend test`.

## Payments (done, T4)

- **Table**: migration `103_create_payments.sql`. Scalar columns plus `lines`, `registration` and `annulment` as JSONB: a payment is always read and written whole, nothing joins by line, and the snapshot must never change with later tariffs, so a child table would add joins and nothing else. `receipt_number` is `UNIQUE`; `request_id` has a partial unique index over live (not annulled) payments, so an annulled payment frees its key as before. Club dates are read as text.
- **Paid-concept guard**: a transaction-scoped advisory lock per member (`pg_advisory_xact_lock`), taken first in every registration and annulment, then the checks on the member's payments. A constraint cannot express it (annulled payments free their concepts, and the offered/enrollment rules read the whole member history), and a row lock would not cover a member's first payment. Different members do not wait for each other except on the receipt counter at the very end. Concurrency tests cover the same concept, the same request id (one member, two members), first-time registrations and annulments.
- **Repository**: `PaymentRepository { list(), inTransaction(work) }`; the unit of work (`PaymentTransaction`) has `lockMember`, `listForMember`, `findByRequestId`, `nextReceiptNumber` (the counter, inside the transaction), `insert`, `lockForAnnulment` and `annul`. The JSON repository is gone; only the file shape check (`payment.shape.ts`) stays, for the importer.
- **Re-registration**: `deregistrations.close(memberId, date, client)` joins the payment's transaction, so a failed close rolls back the payment and its receipt number. A repeated request id still answers with the stored payment.
- **Receipt numbers**: payments, trial classes and rentals all call `receiptCounter.next(client)` inside their own transaction, last, right before the insert. The transition adapter (`createCounterReceiptSeries`) and `shared/receipt-series.ts` are deleted (T6). Each receipt importer raises the counter over its own file, so after a full import it holds the highest number of the three.
- **Importer**: `payments.importer.ts` keeps ids, receipt numbers, request ids and annulments, skips existing ids, fails (writing nothing) when a different payment reuses a receipt number or live request id, and raises the counter to the highest number in its file (trial classes and rentals raise it over theirs).

## Trial classes (done, T5)

- **Table**: migration `104_create_trial_classes.sql`. Scalar columns, `trial_date` as `date` (read back as text), `annulment` as JSONB. `receipt_number` is `UNIQUE`; `request_id` has a partial unique index over live (not annulled) rows, so an annulled one frees its key; `dni` has a CHECK for 7 or 8 digits.
- **Limit**: not a constraint (it depends on the discipline's current limit and on annulled rows). Every charge takes a transaction-scoped advisory lock per (DNI, discipline), replays by request id, counts live rows, and takes the receipt number last from the counter, then inserts. Different people or disciplines never wait for each other, except for the counter row, which keeps the numbers gap-free.
- **Repository**: `TrialClassRepository { list(), inTransaction(work) }`; the unit of work (`TrialClassTransaction`) has `lockPerson`, `findByRequestId`, `countLive`, `nextReceiptNumber`, `insert`, `lockForAnnulment` and `annul`. `list()` keeps the stored order, so the revenue report and the audit labels read the same data as before. The service no longer uses `ReceiptSeries`.
- **Importer**: `trial-classes.importer.ts` keeps ids, receipt numbers, request ids and annulments, skips existing ids, fails (writing nothing) when a different record reuses a receipt number or live request id, and raises the counter to the highest number in its file. The payments importer no longer reads the trial classes file.

## Rentals (done, T6)

- **Tables**: migration `105_create_rentals.sql`: `rental_spaces`, `rental_tenants`, `rental_agreements`, `rental_charges`, with foreign keys among them. A space keeps a `name_key` column (the name with case and accents folded, as the service's `foldText`) under a `UNIQUE` constraint, so names stay unique ignoring both, inactive spaces included. A partial unique index allows one active agreement per tenant and space. A charge has `receipt_number UNIQUE`, a partial unique `request_id` over live rows, a partial unique (tenant, space, period) over live rows (an annulled charge frees both), a CHECK on `period`, and club dates as `date` (read back as text).
- **Repository**: `RentalRepository { read(), listCharges(), inTransaction(work) }`. `read()` returns the same four collections the audit labels used to get from the JSON file; `listCharges()` is what the revenue report reads. The unit of work (`RentalTransaction`) has `get`/`insert`/`update` per catalog kind, `findActiveAgreement`, `lockCharge`, `findChargeByRequestId`, `isMonthCharged`, `nextReceiptNumber`, `insertCharge`, `lockChargeForAnnulment` and `annulCharge`.
- **Rules**: the catalog rules are constraints; the repository maps their unique violations (`23505`) to the same `ConflictError` messages the service threw before. A charge takes an advisory lock per (tenant, space, month), so a repeated request id answers with the stored charge; checks the tenant and space under shared row locks (they cannot be deactivated mid-charge); and takes the receipt number last, so a failed charge leaves no gap.
- **Importer**: `rentals.importer.ts` checks the file shape and that every agreement and charge refers to a space, tenant or agreement in the file, inserts the four collections in order (skipping existing ids), fails (writing nothing) when a different row breaks a unique rule, and raises the counter to the highest charge number.
- **Removed**: `json-rental.repository.ts`, `counter-receipt-series.ts`, `shared/receipt-series.ts` and their tests; trial classes and rentals are out of the backup file list (the PostgreSQL dump covers them).

## Standings and cash count (done, T7)

- **Standings tables**: migration `106_create_standings.sql`: `member_standings` (one row per tracked member: standing, `since`, due months, last payment date), `standing_history` (append-only, `seq` keeps the order) and `standing_run` (one row, the last run's instant; absent means never run). CHECKs on the three standings; club dates are `date` (read back as text).
- **Standings repository**: `StandingRepository { read(), apply(compute) }` keeps its shape. `read()` uses one repeatable-read snapshot. `apply` is one transaction that takes an advisory lock (`standings:apply`), so the daily run and "Actualizar ahora" never interleave: the second run reads the first one's result and adds no duplicate history. It upserts only the members that changed, deletes the ones no longer tracked, appends the history entries beyond the current ones (a result that drops earlier history is refused) and moves the run instant.
- **Standings importer**: `standings.importer.ts` imports the snapshot AND the history, because the history of changes cannot be regenerated from the payments. A member already stored is not replaced, a history entry identical to a stored one is skipped (history has no natural key), and the run instant never moves back. A missing file imports nothing and the first run starts the history.
- **Cash count table**: migration `107_create_cash_counts.sql`: `business_date` is `UNIQUE` (one close per day), `expected` is JSONB (the frozen snapshot), money columns are `bigint` (the counted cash may reach 9 999 999 999).
- **Cash count repository**: `CashCountRepository { list(), insertIfDayOpen(cashCount) }` replaces `mutate`. The insert is one `INSERT ... ON CONFLICT (business_date) DO NOTHING`; no row inserted becomes the old `ConflictError` "The day ... is already closed", also for two concurrent closes. `cashcount.shape.ts` validates a stored close when it is read (INCOME_CONCEPTS including `trialClass` and `rental`) and when it is imported.
- **Importer**: `cashcounts.importer.ts` keeps ids and snapshots, skips existing ids and fails (writing nothing) when a different close takes a date already closed.
- **Removed**: `json-standing.repository.ts`, `json-cashcount.repository.ts`; `standings.json` and `cashcounts.json` are out of the backup file list (the PostgreSQL dump covers them).

## Members, memberships and disciplines (done, 2026-12-06)

Joaquín moved these three before the consent (RNF-09) and the historical import (RF-28), so both are built on PostgreSQL. The expenses and the audit log followed (below).

- **Port kept**: the three services keep `mutate(change)`. The PostgreSQL repository runs it in one transaction under a per-table advisory lock (`lockTable`), reads the rows, runs the pure change and writes back only the rows that changed or disappeared (`database/collection-changes.ts`). The change functions, and their tests, did not move. It reads the whole table per change, which is fine for a club of a few hundred members; if a table grows past that, move that service to intent methods like payments.
- **Members** (`200_create_members.sql`): `dni` and `member_number` are `UNIQUE`, the category and status have CHECKs, `discipline_ids` is `text[]` (order kept), `guardian` and `deactivation` are JSONB, club dates are `date` read back as text. A member stored before disciplines existed is imported with an empty list.
- **Memberships** (`201_create_memberships.sql`): a partial unique index allows one ACTIVE membership per member and discipline, and an ended one needs an end date. The JSON file could not enforce either; if real data breaks one, the importer stops and names the membership.
- **Disciplines** (`202_create_disciplines.sql`): `name_key` (the folded name, same `foldText` as the service) is `UNIQUE`; the unique violation answers with the service's own conflict. The lead teacher must be one of the teachers. The trial class price is `bigint` (`MAX_AMOUNT` is above 32 bits). The importer brings the older single `teacherName` shape to the current one.
- **Importers**: disciplines, members, then memberships, first in `storeImporters`; each skips ids already stored and fails, writing nothing, when a different row breaks a unique rule.
- **Seed**: `pnpm --filter @club-socios/backend seed` writes both stores to PostgreSQL; `runSeed` takes the repositories.
- **Backup**: the three files are out of the file list; the PostgreSQL dump covers them.
- **Tests**: helpers use `sharedPool()` (one schema per test file) so the services' test contexts run on PostgreSQL; repository and importer suites are in `backend/tests/postgres`.

## Expenses (done, 2026-12-07)

Migration `203_create_expenses.sql`: an append-only table (`seq` keeps the stored order), the amount as `bigint > 0`, the category checked against the provisional list in `expense.types.ts` (changing that list needs a new migration). `createPgExpenseRepository` keeps the `list`/`add` port, so the service and its tests did not change. `expenses.importer.ts` runs after the memberships importer and checks the file with `expense.shape.ts`; `expenses.json` left the backup list. The consent (RNF-09) takes the next free number.

## Audit log (done, 2026-12-07)

Migration `204_create_audit_entries.sql`: an append-only `audit_entries` table read in `seq` order, the actor snapshot as three columns and the changed fields as `text[]`. The action and the entity type are not CHECKed in SQL, because both lists grow with the modules; `audit.shape.ts` refuses to read an entry outside them, so the screen never shows a partial log. `createPgAuditRepository` keeps the `append`/`list` port. `audit.importer.ts` runs last; `audit.json` left the backup list, which now holds only the users file and the seeds. The consent (RNF-09) takes migration `205`.

## Member consent (done, 2026-12-09)

Migration `205_add_member_consent.sql` adds the consent (RNF-09) as five columns of `members` instead of a table of its own: the member is always read and written whole, and the consent is one immutable value per member. A CHECK keeps the five columns all empty (a member stored before, so without consent) or complete (`virtual` needs a text version, `paper` has none). `createPgMemberRepository` and `members.importer.ts` read and write them; the importer carries the consent a member has in the JSON and leaves the others without. The numbers `206` and up are free in Joaquín's range.

## Users and sessions (done, 2026-12-12)

Migration `108_create_users_and_sessions.sql` creates both tables. The users repository is an async port; every change of an account takes one table lock, so the "last active head secretary" rule holds under simultaneous changes. Feature document: `odd/tasks/postgres-users-sessions.md`. The number `109` and up are free in Manu's range.

## Risks

- Refactoring `mutate` in payments touches the busiest code; keep the existing service tests as the safety net and run them against PostgreSQL.
- Duplicate or skipped receipt numbers if the counter is not taken inside the insert's transaction.
- Parallel work on one migrations folder, one `server.ts` wiring block and one `backup.sources.ts`.
- A required database for tests and for the club PC: Docker must be running, and the backup must be checked with a real restore.
- The 10 s statement timeout of the pool applies to the importer; it needs its own longer timeout, like the migration script.
