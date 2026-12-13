# Users and sessions in PostgreSQL (RNF-04, RNF-07)

## Objective
Move the user accounts (`backend/data/users.json`) and the login sessions (in memory) to PostgreSQL, so all the club's data is in one place and in the database dump, and restarting the server no longer signs everybody out.

## Sources
- RNF-07 (Modelo PDF): access with user and password, permissions by role. RNF-04: several users at once without overwriting data. RNF-03: daily database backup. None of them says how long a session lasts.
- `docs/postgres-migration-plan.md`: "Users and sessions: out of this migration; decide separately".
- User, 2026-12-12: go ahead.

## Design
- Migration `108_create_users_and_sessions.sql` (Manu's range).
  - `users`: id, name, email (unique on `lower(email)`), password hash, role, active, discipline ids (teachers only), and an insertion order so lists keep today's order.
  - `sessions`: the SHA-256 of the token as the key (never the token itself), user id with `ON DELETE CASCADE`, created at, last seen at.
- The user repository becomes an async port with a PostgreSQL implementation. Each change is one transaction. "Email already used" comes from the unique index, and "the last active head secretary cannot be removed" is checked under a lock, so two simultaneous changes cannot break it.
- The session is resolved once per request, in one middleware that runs before the routers. `authenticate(request)` stays synchronous and reads that result, so the routes that call it do not change. A request without the cookie makes no query.
- First start with an empty `users` table: import `data/users.json` when it exists, otherwise create the demo accounts, as today. Nobody is locked out after pulling this change. `import-json` also carries the users. The JSON file is never written or deleted.
- Backup: `users.json` leaves `backup.sources.ts` because the dump covers it. The dump leaves out the session rows.

## Working assumptions (revisit if the owners object)
- A session ends after 12 hours without use. The cookie stays a browser-session cookie. Today there is no limit while the server runs; a stored session needs one.
- Changing a user's password ends that user's other sessions. Deactivating an account ends all of them.

## Constraints
- TDD: ON (`odd/tasks/members-abm.md`). Runner: `pnpm --filter @club-socios/backend test`; it needs the Docker database.
- The API contract of `/auth` and `/users` does not change, so the frontend is not touched.
- Never print, commit or log password hashes, tokens or the contents of `data/users.json`.
- Delivery: work-unit commits on `manu`; push and PR are the user's decision.

## Tasks
- [x] T1 — Users in PostgreSQL: migration, async repository, services, first-start import, `import-json`, backup sources. Route: delegated direct writer.
- [x] T2 — Sessions in PostgreSQL: store, request middleware, expiry, revocation, dump exclusion. Route: same writer, separate commit.
- [x] T3 — Import the real accounts in the dev database, check login and a server restart, full suite, docs. Route: inline.

## Progress
- 2026-12-12: feature document created.
- 2026-12-12: T1 done. Route: delegated direct writer. RED: the 4 new PostgreSQL suites (repository, concurrency, importer, bootstrap) failed with missing modules before any code. GREEN: 38 tests in those files; the last-head-secretary lock was removed once and the concurrency tests failed, then restored. Ports of the old node tests are vitest suites tests/auth and tests/users. Full backend suite: 159 files / 2478 tests plus tests/database 5 files / 24 tests, all green. Earlier full runs showed 4 to 24 five-second timeouts in files unrelated to users (first test of a file migrating its schema while many files run at once); vitest testTimeout 30 s and hookTimeout 60 s fixed it. Typecheck clean.
- 2026-12-12: T2 done. Route: same delegated writer. RED: pg-session.store tests failed on the missing module, and the two dump tests failed on the missing --exclude-table-data=sessions. GREEN: the store (hash only, 12 h idle expiry, touch every 5 min, one query per resolve, expired rows deleted at login, revokeForUser), the HTTP suite tests/auth/auth.sessions.api.test.ts (restart, logout, password change with and without self, deactivation, database failure gives 500, no query without cookie) and the dump candidates. Full backend suite: 161 files / 2505 tests plus tests/database 5 files / 24 tests, all green; typecheck clean.

- 2026-12-12: T3 done (route: inline). T1 is `cbc810c`, T2 is `04c357f`; the parent reviewed the code of both.
- Runtime check of the built server on a temporary database with synthetic accounts, 13 of 13: first-start import, wrong password, email ignoring case and legacy role, token not stored, **still signed in after a restart**, nothing imported on the second start, role limits, logout of one session, password change, expiry after 12 hours, deactivation, and the last head secretary refused (409).
- Dev database: the first start applied migration 108 and imported the 6 real accounts; every field, password hash included, equals the file (compared without printing them). `pg_dump` with the new argument holds the data of `users` and not of `sessions`.
- The full suite was not run again after the writer's final green run (2505 + 24): no code changed since. No sign-in was made with a real account.
- Finding, test database only: `club_socios_test` holds about 3.5 million files for 579 relations, because `truncateAll` runs `TRUNCATE` on every table before every test and each one writes new files. It makes checkpoints take many minutes and is the likely reason for the timeouts the writer saw. The development database is not affected. Fixed the same day, commit `f88a2ba`: the helpers delete the rows instead (RED: a test that no table gets a new file; GREEN: full suite 2509 + 24), the test database was recreated, and the two `tests/database` checks that failed on leaked `t_*` schemas look only at `public` (proved with a leaked schema: 2 failed before, 24 pass after). One checkpoint had lasted 6 h 15 min.
