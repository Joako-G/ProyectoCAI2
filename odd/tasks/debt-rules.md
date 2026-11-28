# Debt rules

## Objective
Apply the debt rules agreed with the project owners on 2026-11-26 (`docs/team-handoff.md`, rows "Overdue months", "Deregistration", "Old debt on re-registration"; `docs/club-member-agreement.md`).

## Problem
- Owed months are priced at the tariff of the owed month; the club agreement charges them at the updated amount.
- Deregistration is hardcoded at more than 3 unpaid months (`DEFAULT_DEREGISTRATION_THRESHOLD`, `isDeregistered` uses `count > 3`); the owners want 2, editable.
- A deregistered member keeps accruing monthly fees, and can pay enrollment again while old debt stays owed.

## Requirements
- RF-07, RF-10, RF-11: account state and amounts "actualizados"; automatic calculation from tariffs.
- RNF-13: morosity rules are parameters, not code.
- RF-06 and RF-26 say "3 months"; the owner decision of 2026-11-26 overrides them with 2. Record this in the approved source when the PDFs are next revised.

## Scope
- In: rule A (payment-date tariff), rule B (editable threshold, default 2), rule C (freeze debt at deregistration, pay old debt before re-registering).
- Out: "mes sin actividad", the RF-26 scheduled job (separate items in the work split), the "Deben hasta 3 meses" stats buckets beyond reading the threshold.

## Constraints
- TDD: ON. Source: project decision recorded in `odd/tasks/payments.md` (payments module). Runner: Vitest per package, `corepack pnpm --filter @club-socios/backend test` and `corepack pnpm --filter @club-socios/frontend test`. Each behavior task records RED, GREEN, REFACTOR.
- Delivery: work-unit commits on `manu` (no feature branch, per the user's standing choice). Push and PR are the user's decision.
- Receipts, reports and the settlement read the stored payment lines and are not re-priced.

## Tasks
- [x] T1 — Rule A: social and activity fees of any owed month are priced at the tariff in force on the payment date. Route: delegated direct writer (`charge.ts` plus tests in `charge.test.ts` and the notice totals; 2+ files).
  - Change `backend/src/modules/payments/charge.ts` (social and activity lines) to use the payment-month tariff, as enrollment and carnet already do.
  - Rewrite the two tests that pin per-period pricing (`backend/tests/payments/charge.test.ts`), and add a debt-notice total test at a tariff change.
  - Checks: backend test, backend typecheck.
- [x] T2 — Rule B: `deregistrationThreshold` in the pricing configuration, default 2, editable by the head secretary; only due months count (see Decided). Route: delegated direct writer (backend config, standing, callers, frontend Precios section; 2+ non-trivial files).
  - Config type, default on a missing field, validation, service, `PUT /api/pricing/deregistration-threshold`, audit; passed to `accountStanding`/`owedConcepts` by every caller; frontend section in Precios; "3 meses" texts read the parameter.
- [x] T3 — Rule C1: freeze the debt at deregistration; no monthly fees accrue while deregistered. Needs a stored deregistration date, because a derived count "unfreezes" when one old month is paid; shared with the RF-26 job. Route: delegated direct writer (new store, scheduler, account and callers; 2+ non-trivial files). User go-ahead 2026-11-28.
- [x] T4 — Rule C2: re-registration requires the old debt paid first; then enrollment plus the re-registration month as a first-time member; the gap months are not owed.

## Decided
- 2026-11-28 (user): a month counts as unpaid for the standing only once it is due, from day 11 (the day after the surcharge-free tier ends). The current month stays payable from day 1 but does not count before then. Deregistered means 2 or more due, unpaid months (`>=`, not `>`). This applies to debtor too: a member is a debtor only with at least one due, unpaid month.

## Acceptance
- An overdue month is charged at today's tariff in preview, register and debt notices.
- The threshold is editable and drives debtor/deregistered everywhere.
- A deregistered member owes only the months up to deregistration and cannot re-register while owing them.

## Progress
- 2026-11-28: exploration done (payments, standing, account, re-registration, tests, PDF). Feature document created.

- 2026-11-28: T1 done (route: delegated direct writer), commit `5e6f065` `feat(payments): charge owed months at the tariff on the payment date`.
  - RED: 4 failing tests before the change (two rewritten charge tests, a new proration test, a new debt-notice total test: expected 141000, got 127000).
  - GREEN: `charge.ts` social and activity lines use the payment-month tariff. Parent spot check: `vitest run tests/payments/charge.test.ts tests/notices` 128/128 passed.
  - REFACTOR: none needed.
  - Full backend suite (writer, 3 runs): 1394–1396 of 1398 passed; failures were 5 s timeouts in `notice.email.test.ts`, `receipt.api.test.ts` and `audit.coverage.test.ts`, which also failed once on the base and pass alone. Not a clean full run. `corepack pnpm` fails with a pnpm version mismatch on this machine; plain `pnpm` was used. Backend typecheck clean.
  - Review: `gentle-ai review assess` rates it high (payments hot path), review due. The preflight could not start: it requires a declaration of the untracked files (`.claude/`, `frontend/tsconfig.tsbuildinfo`, this document), and the selection was refused as an invalid request. Pending the user's decision.

- 2026-11-28: T2 done (route: delegated direct writer), commit `8f0bea8` `feat(payments): make the deregistration threshold editable and count only due months`. 41 files, +500/−65: over the ~400-line heuristic because it spans config, four callers, the Precios section and tests; not split.
  - RED: 37 failing tests before the change (standing, due day, config service and API, payment service, access, notices, member summary, audit label, frontend Precios).
  - GREEN: `isDeregistered` is `count >= threshold`; `isDue` counts the current month only after the last surcharge-free day (day 10 fallback); `deregistrationThreshold` (default 2, missing value defaulted on read) with `PUT /api/pricing/deregistration-threshold` `{ months }`, head secretary only, audited as `deregistration_threshold`; Precios section "Baja por falta de pago".
  - Writer checks: backend and frontend typecheck clean; frontend 946/946; backend 1430/1433 with the three known 5 s timeouts (two `notice.email`, one `audit.coverage`), 48/48 when rerun alone; `tests/database` run alone: 4 passed, 20 skipped.
  - Parent spot check: backend `tests/payments tests/access tests/notices/notice.service.test.ts tests/members` 590/590; frontend `src/features/pricing` 59/59.
  - Writer decisions kept: advance is offered only when up to date with nothing owed (`canOfferAdvance`); access shows green without `paidThrough` when only the not-yet-due month is owed; `unpaidPeriodCount` still counts the whole payable list, so a member owing October (due) and November (not due) shows 2 months while being a debtor.
  - Left out: the reports stats buckets (`StatsSlides.tsx`, `finance.ts`) still say "3 meses".
  - Review: not run, same untracked-files blocker as T1.

- 2026-11-28: T3 done (route: delegated direct writer), commit `9e338ee` `feat(payments): freeze the debt when a member is deregistered`. 24 files, +1001/−33 (about 600 lines are tests): over the heuristic, not split.
  - RED: four new test files failed on import; 5 caller tests, 2 backup-source tests and 2 path tests failed.
  - GREEN: `deregistrations.json` store (one open record per member, `{ memberId, deregisteredOn, frozenThrough, recordedAt, closedOn? }`, env `DEREGISTRATIONS_FILE`, in the backup sources); pure `reconstructDeregistrationDate` replays the payment history (start of the current stretch at or above the threshold; annulled payments ignored; falls back to the evaluation date when not deregistered); daily scheduler, also at start, wired next to the backup scheduler; `owedConcepts` stops at `frozenThrough`; an open record keeps the member deregistered; `register` evaluates the member first so one old payment cannot escape the freeze.
  - Writer checks: backend 1483/1483 plus `tests/database` 4 passed, 20 skipped; backend and frontend typecheck clean; no frontend change.
  - Parent spot check: backend `tests/payments tests/access tests/members tests/notices/notice.service.test.ts tests/backup` 720/720.
  - Not done: no audit entry for a recorded deregistration (the audit module has no system actor); `account()` does not expose the deregistration date yet.
  - Review: not run, same untracked-files blocker.
- Seam for T4: add `close(memberId, closedOn)`; refuse re-registration while the frozen owed list is not empty; close the record in the same flow; raise the first owed month for `owedConcepts` and the reconstruction to the re-registration month so the gap is never owed and the job does not re-record the member.

- 2026-11-28: T4 done (route: delegated direct writer), commit `f2094ad` `feat(payments): require the old debt paid before re-registering`. 19 files, +612/−50 (about 350 lines are tests): over the heuristic, not split.
  - RED: 21 backend failures (repository close, 409 gate, enrollment availability, first-time charge after re-registering, record closed, gap months, annulment refusal, API) and 4 frontend failures (old-debt message, re-registration group, 409 copy).
  - GREEN: register and preview answer 409 "Pay the previous debt first" while a deregistered member who ever paid owes old months; once paid, `account()` offers `reregistration` and the charge is the first-time path (enrollment, the month's fees, proration); the payment is written first, then the record is closed (a repeated `requestId` finishes a failed close without charging twice); the first owed month is the month of the latest `closedOn`, so the gap is never owed and the job does not re-record; Cobros shows "Está dado de baja. Primero debe pagar la deuda anterior; después puede reinscribirse." with enrollment disabled.
  - Writer checks: backend 1507/1508 (the known `notice.email` 5 s timeout; 18/18 alone), `tests/database` 4 passed, 20 skipped; frontend 951/951; both typechecks clean.
  - Parent spot check: backend `tests/payments tests/access tests/members tests/notices/notice.service.test.ts` 662/662; frontend `src/features/payments` 60/60.
  - Decision for the user: annulling a re-registration payment is refused (409). Reopening the record instead was left out.
  - Not done: no audit entry for the close (no system actor). Review not run (untracked-files blocker).

## Next step
User decision on annulling a re-registration payment. Then follow-ups: separate "vencidas / por vencer" in the account view, reports stats buckets still say "3 meses", system actor for audit, review blocker.
