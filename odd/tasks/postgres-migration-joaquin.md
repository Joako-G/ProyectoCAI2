# PostgreSQL migration — Joaquín's modules (members, memberships, disciplines)

## Objective
Move `members`, `memberships` and `disciplines` from JSON files to PostgreSQL (RNF-04) before the RNF-09 consent and the RF-28 historical Excel import, following `docs/postgres-migration-plan.md` and the pattern Manu used (`odd/tasks/postgres-migration-manu.md`). `audit` and `expenses` stay in JSON for after the consent.

## Decided
- 2026-12-06, user: "Sí, arrancá" to migrating members, memberships and disciplines first, in that order, leaving audit and expenses for after the consent.
- The plan's decisions apply: PostgreSQL required, migration files `200`–`299` for Joaquín, `withTransaction`, no foreign keys across modules yet, each store switches at once with its data imported, JSON never deleted.
- Services keep the `mutate(change)` repository port (the change functions are pure and heavily tested). The PostgreSQL repository runs it as one transaction under a per-table advisory lock: read the rows, run the change, write back only the rows that changed or disappeared. Unique constraints (DNI, member number) back the service checks.
- Tests switch to PostgreSQL (`TEST_DATABASE_URL`, one schema per test file); the JSON repositories and their tests are removed once the PostgreSQL ones pass, keeping only the shape checks for the importer.

## Constraints
- TDD: observe RED before each repository. Runner: Vitest, `pnpm --filter @club-socios/backend test`; the Docker database must be running.
- Delivery: work-unit commits on `JoakoG`; push and PR are the user's decision. Manu's branch already merged.
- Commit messages: conventional commits, no AI attribution (user's global rule).

## Tasks
- [x] T1 — Members to PostgreSQL (migration 200, repository, importer, seed script, tests). Route: inline (one understood change, no writer trigger). Commit: see Log.
- [x] T2 — Memberships to PostgreSQL (migration 201). Route: inline.
- [x] T3 — Disciplines to PostgreSQL (migration 202). Route: inline.
- [x] T4 — Cleanup: backup sources, `docs/postgres-migration-plan.md`, `backup-restore.md`, README, import the local data and verify counts. Route: inline.

## Log
- 2026-12-06: T1 done. RED: `pg-member.repository.test.ts` failed on the missing module. GREEN: migration `200_create_members.sql`; `createPgMemberRepository` (keeps `mutate`, one transaction under an advisory lock on the table, writes only changed/removed rows via `database/collection-changes.ts`); `members.importer.ts` (first in the importer list); `member.shape.ts`; `run-seed.ts` now takes repositories (members in PostgreSQL, disciplines still JSON until T3); `members.json` out of the backup list; `json-member.repository.ts` and its test removed. Test helpers use `sharedPool()` (one schema per test file) and `createMemberRepository()`/`storeMembers()`. Checks: typecheck clean; vitest without `tests/database` 2293 passed; `tests/database` 24 passed.
- 2026-12-06: T2 done. Migration `201_create_memberships.sql` adds a partial unique index (one active membership per member and discipline) the JSON file could not enforce; if real data has a duplicate, the importer stops and names the membership. Same pattern as T1 (`pg-membership.repository.ts`, `memberships.importer.ts`, `membership.shape.ts`); `memberships.json` out of the backup list. Checks: typecheck clean; 2300 vitest tests passed before fixing one assertion in the new repository test, which then passed alone.
- 2026-12-06: T3 done. Migration `202_create_disciplines.sql`: unique folded name (`name_key`, same `foldText` as the service), lead teacher CHECKed against the teachers, price as `bigint` (the first run failed with the largest accepted price, 9 999 999 999, on an `integer` column; the test caught it). The repository maps the unique-name violation to the service's `ConflictError`. The importer brings the legacy `teacherName` shape to the current one (`discipline.shape.ts`). `run-seed.ts` now seeds both stores in PostgreSQL; `disciplines.json` out of the backup list; JSON repository removed. Checks: typecheck clean; vitest without `tests/database` 2309 passed; `tests/database` 24 passed.
- 2026-12-06: T4 done. Docs updated (plan section, `backup-restore.md`, README). Import against the dev database `club_socios`: a dry run first (nothing written), then the real run; counts in PostgreSQL match the files (members 13, memberships 17, disciplines 8) and a second run inserted 0 and skipped all. The importer also loaded Manu's stores into the dev database, which the server now reads from there. The JSON files were not touched. Risk: item 1 (new persisted store, existing data imported, never deleted) and item 5 (new migrations); the service ports and their tests did not change.
- L1 (2026-12-06): "mi colega subio un plan de migraciones, es posible implementarlo antes del excel historico y el concentimiento?" then "Sí, arrancá" (to: migrate members, memberships and disciplines first).
