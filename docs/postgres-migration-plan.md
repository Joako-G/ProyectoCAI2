# PostgreSQL migration plan

Status: **proposal, to agree between Manu and Joaquín before either starts.** Requirement: RNF-04; the owners decided on 2026-11-25 to move every module to PostgreSQL (`team-handoff.md`). Today only face profiles and the entrance log are in PostgreSQL, and they are optional (see [`database.md`](database.md)).

## Where we start

- 13 JSON stores, all created with `createJsonStore` and wired in `backend/src/server.ts`. Services depend on repository interfaces, so each store can be swapped in one place.
- Every JSON write is `mutate(change)`: it loads the whole file, runs a synchronous change and writes the whole file back. This does not map to SQL. Each repository moves to intent methods (for example `insertIfNew`, `annul`, `close`) that run in one transaction.
- The receipt series (`backend/src/shared/receipt-series.ts`) is an in-process lock plus the highest number over payments, trial classes and rental charges.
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
| `standings.json` | Manu | Derived; can be regenerated instead of imported. |
| `cashcounts.json` | Manu | Unique business date. |
| `members.json`, `memberships.json`, `disciplines.json` | Joaquín | Read by Manu's modules through services. |
| `audit.json`, `expenses.json` | Joaquín | Append-only. |
| `users.json` (not a JSON store), sessions (in memory) | Out of scope | See the decisions below. |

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
| Users and sessions | Out of this migration; decide separately. |

## Manu's order (one PR per step)

1. **Foundations** (shared, agreed with Joaquín): `withTransaction`, the receipt counter migration, the contract-test pattern, the importer skeleton, PostgreSQL required at startup.
2. **Pricing config**: small and read by everything; proves the pattern end to end.
3. **Deregistrations and activity pauses**: small, constraint-driven; payments depend on them.
4. **Payments**: intent methods instead of `mutate`, receipt number and paid-concept checks in one transaction, the re-registration close inside the same transaction.
5. **Trial classes**: the limit check and the receipt number in one transaction.
6. **Rentals**: four tables; also fixes the whole-file reads used by the audit labels and the revenue report.
7. **Standings, then cash count**: standings regenerated after payments; cash count last, since it reads the reports.
8. **Cleanup**: backup sources, docs, remove the JSON wiring for the migrated stores.

## Risks

- Refactoring `mutate` in payments touches the busiest code; keep the existing service tests as the safety net and run them against PostgreSQL.
- Duplicate or skipped receipt numbers if the counter is not taken inside the insert's transaction.
- Parallel work on one migrations folder, one `server.ts` wiring block and one `backup.sources.ts`.
- A required database for tests and for the club PC: Docker must be running, and the backup must be checked with a real restore.
- The 10 s statement timeout of the pool applies to the importer; it needs its own longer timeout, like the migration script.
