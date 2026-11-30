# Scheduled standing (RF-26)

## Objective
A daily process stores every active member's account standing (up to date, debtor, deregistered) with the date it started and a history of changes, and a "Morosos" section lists debtors and deregistered members from it.

## Sources
- RF-26: "Actualizar automáticamente el estado de los socios: moroso al vencer la cuota, inactivo a los 3 meses sin pago." The owners changed the threshold to 2 and made it a deregistration with a frozen debt (`odd/tasks/debt-rules.md`).
- User, 2026-11-25: "tenemos que tener una sección de ver si está moroso cuando debe, no solo cuando se calcula la consulta; programemos un proceso."

## Decided (user, 2026-11-30: option A with the proposed defaults)
1. The section shows debtors and deregistered members. Columns: N.º de socio, socio, estado, moroso desde, meses vencidos, total adeudado, último pago, WhatsApp link (the same link as Avisos).
2. "Moroso desde" is the due date of the oldest unpaid month (the day after the surcharge-free tier, day 11 today).
3. Every standing change is kept in a history, with no expiry.
4. Becoming a debtor sends nothing automatically (mass WhatsApp is still the club's decision).
5. Deregistration does not set the member inactive: the member stays active with a deregistered standing, so re-registration keeps working.
6. The process runs at start and daily, and the head secretary has an "Actualizar ahora" button.

## Design constraints
- The stored standing is a read model for the section and the history only. Cobros, the account, the entrance check and registration keep deriving the standing live; the stored one may be stale until the next run.
- The deregistration records (freeze) stay a separate store with their own meaning.
- One shared computation with `accountStanding` so the two never diverge.
- The stored field is called `standing`, never `status` (the member `status` is administrative).

## Constraints
- TDD: ON. Source: `odd/tasks/debt-rules.md` (payments module). Runner: Vitest per package, plain `pnpm --filter <package> test`.
- Delivery: work-unit commits on `manu`; push and PR are the user's decision.

## Tasks
- [x] T1 — Backend: standing store with history, the daily evaluation (sharing the deregistration pass), "since" reconstruction, `GET` for the section, `POST` "Actualizar ahora" (head secretary). Route: delegated direct writer (new store, service, scheduler, routes; 2+ non-trivial files).
- [x] T2 — Frontend: "Morosos" section with the decided columns, the update button and a member's standing history. Route: same writer, separate commit.

## Progress
- 2026-11-30: exploration done (deregistration scheduler, member summary, debt notices, access, reports). `manu` fast-forwarded to `main` (`1477b12`). Feature document created.

- 2026-11-30: T1 done (route: delegated direct writer), commit `0abafd8` `feat(payments): store each member's standing daily with its history`. 28 files, +958/−27 (about 500 lines of tests): over the heuristic, not split.
  - RED: 16 failing tests and 2 suites failing at import (service, API, route matrix, permissions, paths, backup sources, scheduler).
  - GREEN: `modules/standings` with `standings.json` (env `STANDINGS_FILE`, in the backup sources); `runChecks` runs deregistrations then standings, each isolated; one daily scheduler; `GET /api/standings/debtors`, `GET /api/standings/members/:memberId/history` (`notices:read`), `POST /api/standings/refresh` (new `standings:refresh`, head secretary).
  - REFACTOR: `payments/member-account.ts` `deriveMemberAccount`, shared by debt notices, the deregistration pass and the standing pass.
- 2026-11-30: T2 done (same writer), commit `e8a86f0` `feat(payments): list debtors and deregistered members in Morosos`. 16 files, +619/−5.
  - RED: the view and API test files failed at import; 3 navigation tests failed.
  - GREEN: "Morosos" section at `/morosos` after Avisos, with the 8 decided columns, "Actualizado el …", "Actualizar ahora" for the head secretary, and a per-row "Historial" dialog.
- Writer checks: backend 1773/1773 plus `tests/database` 4 passed, 20 skipped; both typechecks clean; frontend run file group by file group, 1039/1039 (the whole-suite run hung again for over 9 minutes).
- Parent spot check: backend `tests/standings`, deregistration scheduler and notice service 44/44; frontend `src/features/standings src/layouts` 58/58.
- Decisions that differ from what the user was told: "Actualizar ahora" is NOT audited (the writer treats it like the daily run, which rewrites derived state). A member who paid after the last run stays listed with a live total of 0 until the next run.
- Other decisions: `since` for up to date is the day a run first saw it; `dueMonths` and the last payment come from the run, the total and WhatsApp link are live.
- Not done: browser check. Follow-up: the whole frontend suite hangs in one run on this machine (seen twice).

- 2026-11-30: the user chose to hide members who already paid. Done inline, TDD: RED observed ("hides a debtor who has paid since the last run…": `expected [ '4', '2', '1', '3' ] to not include '3'`), GREEN: a stored debtor missing from the live debt notices is hidden; a deregistered member stays listed until re-registering. The API test stub now lists the debtor that still owes. Backend 1774/1774 plus `tests/database` 4 passed, 20 skipped; typecheck clean.
- "Actualizar ahora" stays unaudited (the user was told; no change requested).

## Next step
Feature complete on `manu`. Push and PR are the user's decision.
