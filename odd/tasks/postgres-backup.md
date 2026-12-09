# PostgreSQL backup (RNF-03, second part)

## Objective
The daily backup also copies the PostgreSQL database, so face profiles and entry logs are no longer lost if the database or the PC fails. A written procedure and a rehearsal prove that it can be restored.

## Problem and why
- RNF-03: "Backup automático diario de la base de datos, con copia en un dispositivo externo y un procedimiento de restauración documentado." Acceptance: data loss of at most one day and a restore in under two hours.
- The backup module copies only JSON files. Face descriptors (`face_profiles`) and the entrance log (`access_entries`) live in PostgreSQL, so they have no copy. `odd/tasks/face-recognition-demo.md` and `odd/tasks/entrance-display.md` both list this as an open item.
- The database will grow as modules migrate from JSON to PostgreSQL, so the backup must cover every table without a hand-kept list.

## Scope
- In:
  - A logical dump of the whole database, taken inside the existing daily copy and the "Hacer un respaldo ahora" button, saved next to the JSON files.
  - Status on the Respaldo screen.
  - A restore procedure, and a restore rehearsal into a scratch database.
- Out:
  - Point-in-time recovery and replication.
  - Encrypting the backup folder.
  - Restoring from the screen.
  - Moving other modules to PostgreSQL.

## Decisions
- User, 2026-11-08: add the PostgreSQL backup next.
- Findings from the environment: this PC has no `pg_dump` on `PATH`, and the database runs in Docker from `docker-compose.yml`, service `db`.
- Provisional, not confirmed by the club:
  - The dump is made with `pg_dump` custom format (`-Fc`), which is compressed and restorable with `pg_restore`. It is taken through `docker compose exec -T db pg_dump`, with a fallback to a `pg_dump` found on `PATH`, and an environment override for the command.
  - The dump file is named `database.dump`, lives in the same dated copy folder as the JSON files, and is listed in the manifest. Retention is unchanged, so one folder is one restorable copy.
  - If `DATABASE_URL` is not set the database part is skipped silently.
  - If the dump fails, the JSON files are still copied and the run is reported as partial. The status keeps the failure code visible, and older copies are never deleted because of a failure.

## Constraints
- A dump holds biometric descriptors, so it is as sensitive as the database. Nothing about its contents goes to logs or to the screen, only sizes and codes.
- The password never appears on a command line or in logs. It goes through the environment of the child process only.
- No shell: the child is started with an argument list, with a timeout and no unbounded output held in memory.
- A failed dump never deletes or overwrites a good one. The file is written under a temporary name and renamed only when complete.
- `BACKUP_DIR` on an external drive must be protected, for example with BitLocker. This goes in the restore guide.
- Conventions: `docs/AI-CODING-GUIDE.md`. UI copy in Spanish, identifiers and comments in English. Synthetic data only.

## TDD
Mode: ON. Source: explicit user choice recorded in `odd/tasks/members-abm.md`. Runner: Vitest through `pnpm --filter <package> test`. Database tests are skipped without `TEST_DATABASE_URL`.

## Delivery
Work on `manu` (user preference), one work-unit commit per task. Push and PR remain the user's decision.

## Tasks
- [x] T1 — Database dump in the backup run. Route: delegated direct writer (one bounded writer for T1–T3). Done 2026-11-08, see Progress.
  - A port for running the dump, with an implementation using the argument list, timeout and temporary file.
  - Manifest and status fields, and failure handling.
  - Acceptance:
    - The copy folder holds `database.dump` when the database is configured.
    - A failed dump leaves the JSON copy intact and the run partial.
    - No password or content in logs or responses.
    - Without `DATABASE_URL` nothing changes.
- [x] T2 — Respaldo screen and restore guide. Route: same writer. Done 2026-11-08, see Progress. The browser check of the screen is left to the caller (the backend must be restarted first).
  - The screen shows the database part: included, failed with its code, or not configured.
  - `docs/backup-restore.md` explains how to restore the database, and how to protect an external drive.
- [x] T3 — Restore rehearsal with evidence. Route: same writer. Done 2026-11-08, see the rehearsal record below.
  - Dump the development database, restore it into a temporary database, compare table row counts, and drop the temporary database. Record the command lines and numbers in this document.

## Checks
- Backend and frontend tests and typechecks, with Docker running.
- Browser check of the Respaldo screen.
- The rehearsal in T3.

## Open items
- Owners: the external drive, how many copies to keep, and who may restore.
- Encryption of the backup folder.
- Restoring while the backend is running is not covered. The guide says to stop it first.

## Progress
- 2026-11-08: the plan is agreed; this document was created. This PC has no `pg_dump`, and Docker is available.

- 2026-11-08 T1 (writer):
  - RED: `vitest run tests/backup` failed with `Cannot find module '../../src/modules/backup/backup.dump.js'` in `backup.dump.test.ts` and `backup.service.test.ts` (2 suites failed, 19 old tests passed).
  - GREEN: `tests/backup` 5 files, 70 tests passed. Real dump of `club_socios_test` through the Docker `db` service passed (`tests/database/backup-dump.test.ts`, 1 test, not skipped). Full backend suite: 70 files / 1162 tests plus 5 files / 24 database tests passed; typecheck clean. One earlier full run had a single unrelated failure (`reports API: discipline settlement > answers 404 for an unknown discipline and 400 for a bad month or a missing discipline`); it passed alone and on the rerun (looks like a load-related timeout, not investigated).
  - Command resolution (`backend/src/modules/backup/backup.dump.ts`): 1) `PG_DUMP_COMMAND` (JSON array or space-separated; used alone; connection passed as `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`, `PGPASSWORD`); 2) `docker compose -f <repo>/docker-compose.yml exec -T -e PGPASSWORD db pg_dump -U <user> -d <db> -Fc -w`, only for a database on this computer and when the compose file exists; 3) `pg_dump -Fc -w` on the PATH with the `PG*` variables. A command is skipped for the next only when it cannot start; a command that ran and failed is `DATABASE_DUMP_FAILED`; none able to start is `DATABASE_DUMP_UNAVAILABLE`.
  - Manifest `database` and status `database.{lastCopy,lastFailure}`: `{state:'not_configured'}`, `{state:'included', file:'database.dump', format:'pg_dump-custom', bytes}` or `{state:'failed', code}`. The copy result gains `database` and `partial`; a partial copy still answers 201.
  - Decision gaps: (1) a copy whose dump failed counts as a good copy for the scheduler (no hourly retry until a day passes) and for retention, so after many failing days the last copy that holds a dump could be pruned; (2) on Windows a timeout kills the Docker CLI process, and `pg_dump` inside the container may run on until its pipe breaks; (3) copies from before this change read as "not configured".
  - Route: `route-matrix`, `scheduler` and `api` tests only needed the new fields.

- 2026-11-08 T2 (writer):
  - RED: `vitest run src/features/backup` had 5 failing tests (`shows the database part of the last copy with its size`, `shows a very small dump as a minimum size instead of 0 MB`, `warns that the last copy has no database, and shows the code on the line`, `says the database is not configured, without a warning`, `says a manual copy was made without the database when the dump failed`), each with `Unable to find an element with the text: Base de datos: ...`.
  - GREEN: frontend suite 72 files / 733 tests passed; typecheck clean. Two earlier full runs each had one failure that passed alone: `src/App.routing.test.tsx > opens Respaldo at /respaldo ...` (a real miss: its status fixture lacked `database`, fixed) and `src/App.navigation.test.tsx > shows a teacher only Mis disciplinas ...` (26 ms, passed alone and on the next full run; looks like a flake).
  - The Respaldo screen shows "Base de datos: incluida (X MB)", "... no se pudo copiar (código)" with a warning alert, or "... no configurada"; a manual copy with a failed dump says "Respaldo realizado, pero sin la base de datos."
  - Restore commands were run for real against a scratch database (see T3). Verified: `docker compose cp` + `pg_restore` works in every shell; Git Bash `< database.dump` works; Windows PowerShell 5.1 `Get-Content | docker ...` fails (binary corrupted), so the guide says not to use it. Git Bash rewrites `/tmp/...` unless `MSYS_NO_PATHCONV=1`. A Command Prompt `<` redirect was not verified.
  - Decision gap: the BitLocker steps are written from general Windows knowledge, not run on the club's drive.

- 2026-11-08 T3 (writer): restore rehearsal done, no failure. Record below.

- 2026-11-08 follow-up (writer): `fix(backup): retry a failed database dump and keep the last good one`, from the review warnings R1-001, R3-failed-dump-counts-good, R4-partial-copy-counts-as-good, R3-docker-no-fallback and R2-failed-state-code-untyped (they closed decision gap 1 of T1).
  - Behavior: a copy is good only when its database part is `included` or `not_configured`; the status gains `lastGoodAt`, while `lastSuccessAt` stays the newest copy and a partial copy is still reported as partial. When the newest copy has a failed dump, the scheduler copies again at its next hourly check once that copy is at least one hour old. Retention keeps, per club day, the newest copy with a good dump (the newest copy if none), the newest copy with a good dump overall, the 5 most recent copies and the one just made; an unreadable manifest counts as not good and is kept only by those rules. A `docker compose exec` that starts but cannot reach Docker or the `db` service (stderr marker, and no `pg_dump:` message) falls through to the next candidate; if all do, `DATABASE_DUMP_UNAVAILABLE`; a real `pg_dump` failure still stops the chain. The failed code is the union `DatabaseFailureCode`.
  - RED: `vitest run tests/backup` had 10 failing tests: 2 in `backup.dump.test.ts` (`moves on to the next command when the container engine or the db service is not available`, `reports DATABASE_DUMP_UNAVAILABLE, and leaves no file, when every command fails because the engine is not available`), 1 in `backup.scheduler.test.ts` (`tries again at the next hourly check when the newest copy has no database dump ...`) and 7 in `backup.service.test.ts` (`a failed dump and the last good copy`: last good vs newest, no last good, day keeps the good one, day with no dump, never prunes the last good dump, corrupt manifest, unknown code).
  - GREEN: backend 70 files / 1174 tests plus 5 files / 24 database tests; frontend 72 files / 733 tests; both typechecks clean. The Respaldo screen needed no change.
  - Decision gaps: (1) the engine-unavailable markers are English Docker messages (`Cannot connect to the Docker daemon`, `no such service`, `service "db" is not running`, ...) and were not checked against a stopped Docker Desktop; an unrecognised message stays `DATABASE_DUMP_FAILED` and is retried hourly anyway; (2) the screen still says "Último respaldo correcto" for the newest copy even when its dump failed (the warning above it says so); (3) an unreadable newest manifest does not trigger the hourly retry.

## Restore rehearsal (2026-11-08)
Source: development database `club_socios` (only read). Target: temporary database `club_restore_check` in the same Postgres (`pgvector/pgvector:0.8.1-pg17`, container `proyectocai2-db-1`), dropped at the end.

1. Dump with the implementation (`createPgDumper` from the built `dist`, which resolved to `docker compose -f <repo>/docker-compose.yml exec -T db pg_dump -U club -d club_socios -Fc -w`): 6,978 bytes, 553 ms.
2. `docker compose exec -T db psql -U club -d club_socios -c "CREATE DATABASE club_restore_check"`
3. `docker compose cp database.dump db:/tmp/database.dump`
4. `docker compose exec -T db pg_restore --clean --if-exists --no-owner -U club -d club_restore_check /tmp/database.dump` -> exit 0, 606 ms. (The first attempt from Git Bash failed with `could not open input file "C:/Users/.../Temp/database.dump"` because Git Bash rewrote `/tmp/...`; with `MSYS_NO_PATHCONV=1` it worked. The guide says so.)
5. Compared with `psql -At`:

| | `club_socios` | `club_restore_check` |
| --- | --- | --- |
| `access_entries` | 11 | 11 |
| `face_profiles` | 2 | 2 |
| `schema_migrations` | 3 | 3 |
| extensions | plpgsql 1.0, vector 0.8.1 | plpgsql 1.0, vector 0.8.1 |

6. Restoring again over the already restored database with the Git Bash form `... pg_restore --clean --if-exists -U club -d club_restore_check < database.dump` exited 0 and left `access_entries` at 11 (a second run is safe).
7. Windows PowerShell 5.1 `Get-Content -Raw database.dump | docker compose exec -T db pg_restore ...` exited 1 (binary corrupted). A Command Prompt `<` redirect was not verified.
8. `docker compose exec -T db rm /tmp/database.dump`, then `DROP DATABASE club_restore_check`; the database list afterwards: `club_socios`, `club_socios_test`, `postgres`, `template0`, `template1`. `access_entries` in `club_socios` still 11.

Limits: the development database is tiny (about 7 KB), so the timings say nothing about the two-hour restore goal with real data; repeat the rehearsal on a copy of real data before relying on it. The dump was restored on the same Postgres version and image that made it.

- 2026-11-08: Gentle-AI reviews, consent granted each time; both approved and acknowledged.
  - `a27ad30`..`8af8d35` (lineage `review-44e837ce366bcfbd`, 22 files, 1,023 lines, high risk): approved with warnings about a failed dump counting as a good copy (`R1-001`, `R3-failed-dump-counts-good`, `R4-partial-copy-counts-as-good`) and about Docker having no fallback (`R3-docker-no-fallback`). Both were fixed in `a99078b`.
  - `8af8d35`..`a99078b` (lineage `review-0ffdf869b4f70c3f`, 11 files, 245 lines, high risk): approved, four suggestions for later (`R2-001` to `R2-004`).
  - Browser check as `demo@club.test`: after restarting the backend, `Hacer un respaldo ahora` made a copy holding `database.dump` (6,978 bytes, header `PGDMP`), and the Respaldo screen shows `Base de datos: incluida`. The failure markers for a stopped Docker Desktop were not exercised on a stopped engine; the message `error during connect` seen earlier on this PC matches the first marker.

## Next step
Caller: restart the backend, check the Respaldo screen in the browser, and take a first real copy with "Hacer un respaldo ahora". Owners still decide the external drive, copies to keep, who may restore, and encryption.

## Restore rehearsal after the PostgreSQL migration (2026-12-09)
Every store except users now lives in PostgreSQL, so this rehearsal covers a total loss of the database.
1. Row counts of all 23 tables recorded (`members` 14, `payments` 12, `audit_entries` 68, `receipt_counter` 14, ...).
2. Backup taken from the Respaldo screen ("Hacer un respaldo ahora"): `backend/backups/backup-20261209T182847Z`, `database.dump` 64,722 bytes, `manifest.json` `database.state` `included`.
3. Backend stopped; `DROP DATABASE club_socios WITH (FORCE)` and `CREATE DATABASE club_socios OWNER club` to simulate a lost Docker volume.
4. Restored with the three commands of `docs/backup-restore.md` ("Restore the database", any shell, Git Bash with `MSYS_NO_PATHCONV=1`), run from the project folder: `pg_restore` exit 0, about 3 seconds, no errors.
5. All 23 table counts identical to step 1; receipt counter 14; `vector` extension present.
6. Backend started on the restored database with no migration to apply; sign-in, members, a member's receipts and standing, the debtors list and the Respaldo status all worked.
Context: earlier the same day WSL lost Docker Desktop's distribution and the database volume with it; the data was reloaded from the JSON files with `import-json`. Once the JSON files are retired, the database dump is the only copy: the backup must go to an external drive (owners' decision still pending).
