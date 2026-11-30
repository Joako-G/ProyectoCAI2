# Month without activity

## Objective
Let a secretary mark a month as "sin actividad" for one of a member's disciplines, so that month owes only the social fee, not that discipline's activity fee.

## Problem
The club agreement says a member who does not attend for a month pays only the social fee (`docs/club-member-agreement.md`). Today every active membership owes its activity fee every month (`backend/src/modules/payments/account.ts`, `owedConcepts`).

## Rules (owners, 2026-11-26)
- Any secretary may mark it (secretary and head secretary), not only the head secretary.
- Only during that month: the current month of the club time zone, never a past or a future month.
- The system never infers absence from the entrance log; the mark is always manual.
- The month then owes the social fee only for that discipline; other disciplines and the social fee are unchanged.
- Source: `docs/team-handoff.md`, row "Month without activity".

## Working assumptions (not stated by the owners; revisit if they object)
- A mark can be undone during the same month by any secretary.
- A month whose activity fee for that discipline is already paid (non-annulled payment) cannot be marked.
- A deregistered member (frozen debt) cannot be marked.
- Each mark and undo is audited with the signed-in user as the actor.

## Scope
- In: stored marks, API, `owedConcepts` skipping the marked activity fee, Cobros/member account control, audit.
- Out: rosters and the teacher settlement ("al día" lists), reports, attendance tracking.

## Constraints
- TDD: ON. Source: `odd/tasks/payments.md` (payments module decision). Runner: Vitest per package; use plain `pnpm --filter <package> test` (corepack pnpm fails on this machine with a pnpm version mismatch).
- Delivery: work-unit commits on `manu`; push and PR are the user's decision.

## Tasks
- [x] T1 — Backend: store, API, owed concepts, audit. Route: delegated direct writer (new store, service, routes, account, tests; 2+ non-trivial files).
- [x] T2 — Frontend: control in Cobros / the member account to mark and undo the current month per discipline, with the owed list updated. Route: same writer, separate commit.

## Acceptance
- After marking, the current month's activity fee for that discipline disappears from the owed list, preview and charge; the social fee stays.
- Marking a past or future month, an already paid fee, or for a deregistered member is refused with a clear message.
- Undo restores the fee during the same month.
- Both actions appear in the audit trail.

## Progress
- 2026-11-29: feature document created. `manu` fast-forwarded to `main` (`e021585`).

- 2026-11-30: T1 done (route: delegated direct writer), commit `19d489f` `feat(payments): let a secretary mark a month without activity`. About 800 lines with tests: over the heuristic, not split.
  - RED: 11 failing tests and 4 new test files failing to load (repository, service, API, callers).
  - GREEN: `activity-pauses.json` (env `ACTIVITY_PAUSES_FILE`, in the backup sources); `POST /api/payments/members/:memberId/activity-pauses` `{ disciplineId }` (201) and `DELETE .../activity-pauses/:disciplineId` (204), `payments:collect`; only the current club month; 409 for a discipline not active this month, a fee already paid, a deregistered or inactive member, a duplicate mark, nothing to undo; `owedConcepts` skips the marked activity fee in every caller; account exposes `activityPauses`; audited as `activity_pause` (member id as entity id).
- 2026-11-30: T2 done (same writer), commit `c38f0ed` `feat(payments): mark and undo a month without activity in Cobros`.
  - RED: 8 failing tests (PaymentsView mark, confirm, undo, Spanish refusal; API; error mapping; audit label).
  - GREEN: `ActivityPauses.tsx` in Cobros: "Sin actividad este mes" with inline confirmation, "Sin actividad (mes actual)" with "Deshacer"; hidden without collect rights, for inactive or deregistered members, or with nothing to mark.
- Writer checks: backend 1560/1561 (one known `audit.coverage` 5 s timeout; 32/32 alone), `tests/database` 4 passed, 20 skipped; frontend 963/963; both typechecks clean.
- Parent spot check: backend `tests/payments` plus audit labels 398/398; frontend `src/features/payments` 71/71.
- Decisions beyond the document: an inactive member cannot be marked; undo is allowed even if the member became deregistered since; the audit entry does not name the discipline.
- Not done: browser check. Two attempts on 2026-11-30 found the browser pane hidden and still on the login screen, so no session reached it. Review not run (untracked-files blocker).

## Next step
Browser check in Cobros when a demo session is available in the browser pane; otherwise the user checks it in their own browser.
