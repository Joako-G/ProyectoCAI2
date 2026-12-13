# Club installation (RNF-01, RNF-02, RNF-04, RNF-12)

## Objective
Install the system on the club's main PC (Windows) as one program that starts by itself and that the other PCs of the local network open in a browser, with a short guide to do it.

## Problem
The system only runs in development mode: Vite serves the screens, two terminals must stay open, a production cookie would refuse to sign in over the club's network (it requires HTTPS), and a new installation creates demo accounts with a known password.

## Sources
- RNF-01: on-premise, on the club's local network, members and cash desk work without internet. RNF-02: available during the office hours. RNF-04: at least 3 simultaneous workstations. RNF-12: works on the club's PCs.
- User, 2026-12-12: build the four missing pieces, then write the guide.

## Design
"Club mode" is `NODE_ENV=production`. Without it nothing changes for development or tests.

1. **One program.** In club mode the backend serves `frontend/dist`: the files as they are, and `index.html` for any other page address, so a reload of `/socios` works. `/api`, `/auth`, `/users` and `/health` are never answered with the page, and an unknown file is a 404. `index.html` is not cached; the hashed files under `assets/` are. If the build is missing the server refuses to start and says which command creates it. No cross-origin access in club mode unless `FRONTEND_ORIGIN` is set.
2. **Sign-in over the local network.** The cookie is `Secure` only when `COOKIE_SECURE=true`, for an installation behind HTTPS. It stays `HttpOnly` and `SameSite=Lax`.
3. **First account.** In club mode the demo accounts are never created. `create-head-secretary` asks for the name, the email and the password (hidden, twice) and creates the first head secretary, with the rules of the users screen. It refuses when an active head secretary already exists. With no account the server starts and its log says which command to run.
4. **Start by itself.** PowerShell scripts in `scripts/club/`, for Windows PowerShell 5.1:
   - `setup.ps1`: checks Node, pnpm and Docker; creates the two `.env` files with a random database password when neither exists (never overwrites one); starts the database, installs, builds and applies the migrations. Safe to run again, for an update too.
   - `start.ps1`: waits for Docker and the database, runs the backend in club mode, writes a log with a size limit and starts it again if it stops.
   - `autostart.ps1`: registers (or removes) a scheduled task that runs `start.ps1` when the user signs in to Windows, and opens the port to private networks only.

## Accepted limits
- On the local network the traffic is plain HTTP, so the network must be the club's own and protected. HTTPS is out of scope.
- A browser allows the camera only on the same PC or with HTTPS, so face recognition works only on the main PC. DNI entrance works anywhere.
- Docker Desktop starts when a user signs in to Windows, so the main PC has to be signed in.

## Constraints
- TDD: ON (`odd/tasks/members-abm.md`). Runner: `pnpm --filter @club-socios/backend test`; it needs the Docker database.
- No `.env` file is read, printed or committed. Nothing is registered or opened on a developer's PC while building this.
- Delivery: work-unit commits on `manu`; push and PR are the user's decision.

## Tasks
- [x] T1 — Backend club mode: static files, cookie, CORS, no demo accounts. Route: delegated direct writer.
- [x] T2 — `create-head-secretary`. Route: same writer, separate commit.
- [x] T3 — `scripts/club/*.ps1`. Route: same writer, separate commit.
- [x] T4 — Check an installation in a clean copy (own ports and database), access from a network address, and the guide. Route: inline.

## Progress
- 2026-12-12: feature document created.
- 2026-12-12: T1 done (delegated direct writer, TDD ON). RED: the 3 new/extended suites failed (club-mode config and API suites could not import `club-mode.js`; bootstrap suite rejected `demoAccounts` and the club-mode warning; 11 failed, 18 passed). GREEN: 37 tests in those 3 files. Full run: typecheck clean; backend suite 164 files / 2538 tests plus 5 files / 24 tests of the sequential database suites, all passed. New: `config/club-mode.ts` (club mode, `COOKIE_SECURE`, CORS, `WEB_DIR`, missing-build check), `middlewares/web-app.ts` (static files and page fallback), options `webDir`, `cookieSecure`, `frontendOrigin: false` on `createApp`, `demoAccounts: false` on `ensureInitialUsers`.
- 2026-12-12: T2 done (same writer, TDD ON). RED: `create-head-secretary.test.ts` could not import `head-secretary.setup.js` (no tests ran). GREEN: 15 tests (rules of the users screen, refuses when an active head exists, legacy admin counts, recovery with no active head, duplicate email in any case, 8 parallel runs create one, same person typed 4 times at once creates one, waits on the users advisory lock, hidden input editing, command refuses without a terminal or without DATABASE_URL). Full run: typecheck clean; backend suite 165 files / 2553 tests plus 5 files / 24 tests sequential, all passed. Logic in `modules/users/head-secretary.setup.ts`; thin prompt in `scripts/create-head-secretary.ts` (Spanish messages, password hidden and typed twice, refuses without a terminal); script `create-head-secretary` in `backend/package.json`. No audit entry: `audit_entries.actor_id` is NOT NULL and the audit service snapshots the actor from `users`, so the model has no entry without a signed-in actor. Not run by hand against a real terminal (needs an interactive TTY).
- 2026-12-12: T3 done (same writer; no backend file changed, so no backend suite). Added `scripts/club/setup.ps1`, `start.ps1`, `autostart.ps1` and a shared `club-lib.ps1`, all ASCII-only, plus `logs/` in `.gitignore`. Checked without side effects: the four files parse with the Windows PowerShell 5.1 parser; `autostart.ps1 -WhatIf` and `-Remove -WhatIf` run (nothing registered or opened); a throwaway PowerShell test script (outside the repository) passed 38 of 38 checks over the pure parts in a temporary folder with spaces (32-char URL-safe passwords from the crypto generator, both `.env` files without BOM and with the same password, never overwritten, rotation of the log, restart delay, bounded waits, process output copied to the log, `NODE_ENV=production` reaching the process, native exit codes, `start.ps1 -CheckOnly`, single-instance lock). `setup.ps1` was run only inside throwaway project copies: it stops on a `.env` password mismatch and on a single `.env`, and in a fresh copy creates both files then stops at `docker compose` (no compose file there); the existing-volume check found this PC's volume by project name. NOT run: a real install, `start.ps1` loop with Docker and the server, the elevated firewall step, registering the scheduled task, `-Remove` of a real registration.
- 2026-12-12: T4 done (inline). A real installation in a separate copy with a space in its path, its own database (port 5499) and port 3950, removed afterwards:
  - `setup.ps1`: 4 minutes, 20 migrations. Run again while the system was open: the two `.env` files unchanged, nobody signed out.
  - `create-head-secretary` in a real Windows console: account created, password never on the screen.
  - Through the PC's network address: page, assets, face models, sign-in, 401 without a session, no demo account, backup with the database included.
  - `start.ps1`: a killed server comes back with the session kept, a second copy does nothing, the database stopped and started is recovered, and a server left by a hard stop is closed and replaced.
  - Found and fixed (`5a62431`): the address shown first was the internal WSL one, which other PCs cannot open; `setup.ps1` failed at the end when `PORT` was missing, because PowerShell reads `$port` and `$Port` as one variable. Also removed the texts that called the users and login screens a demo (RED: 1 failed; GREEN: 11).
  - Full run: typecheck clean; frontend 117 files / 1211 tests; backend 165 files / 2553 plus 5 files / 24.
  - NOT verified, to check on the club's PC with the list in the guide: the scheduled task and a Windows restart, the firewall rule, another physical PC, the printer.
