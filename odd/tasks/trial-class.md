# Trial class

## Objective
Charge a "clase de prueba" to a person by DNI, without creating a member, with per-discipline price and limit, a numbered receipt, a history, and the money going to the teacher (RF-09).

## Sources
- Design agreed with the owners on 2026-11-26: `docs/team-handoff.md`, rows "RF-09 trial class".
- RF-09 (Modelo PDF) lists "clase de prueba" as a concept of a member payment; the owners' design makes it a separate non-member record. Record this in the approved source when the PDFs are revised. RF-14 (numbered printable receipt) and RF-17 (Arqueo totals) apply.
- Informe de Relevamiento CU-15 "Cobrar clase de prueba" (AS-IS): concept PRUEBA, a receipt is issued.

## Rules agreed
- A trial class never creates a member. Record: DNI, first name, last name, discipline, date, amount, teacher, receipt number, user who charged.
- Each discipline has a trial class price and a limit of trial classes per person (2 by default), edited by the head secretary with the teacher in charge.
- Charged in Cobros by DNI; the limit counts that DNI's trial classes in that discipline; no surcharge, no social fee.
- History searchable by DNI and discipline; a member's record shows the trial classes of their DNI.
- 100% of the money goes to the teacher. The settlement line is Joaquín's work.
- Whether the person is fit (apto) is not recorded.

## Confirmed rules (proposed defaults, all confirmed by the user on 2026-11-30)
1. Annulment like payments: head secretary only, with a reason; annulled trial classes do not count toward the limit.
2. Payment methods: the same four as member payments.
3. DNI: the same rule as members (7–8 digits, dots and spaces stripped).
4. Receipt number: one correlative series shared with member payments.
5. Refused when the discipline is inactive or has no trial price set.
6. A member may take trial classes in a discipline they are not enrolled in; the same limit applies.
7. Name prefilled when the DNI belongs to a member; typed otherwise.
8. The price is stored on the record, so later price changes never alter old receipts.
9. The teacher stored is the discipline's lead teacher (id and name at the time).
10. Trial income is added to the revenue report (Joaquín's area) so the Arqueo expected cash includes it; Joaquín is told before it lands.

## Constraints
- TDD: ON. Source: `odd/tasks/payments.md` and `odd/tasks/disciplines.md`. Runner: Vitest per package, plain `pnpm --filter <package> test` (corepack pnpm fails here).
- Delivery: work-unit commits on `manu`; push and PR are the user's decision.

## Tasks
- [x] T1 — Discipline settings: `trialClassPrice` (not set means trial classes cannot be charged) and `trialClassLimit` (default 2) in backend and the discipline form. Route: delegated direct writer (backend disciplines + frontend form; 2+ non-trivial files). Does not depend on the proposed defaults.
- [x] T2 — Trial class record and charge (backend): store, validation, limit, shared receipt allocator, idempotent `requestId`, routes under `/api/payments/trial-classes`, audit `trial_class`, annulment.
- [x] T3 — Receipt PDF for a trial class.
- [x] T4 — Cobros UI: charge form (entry from "no member found" and a standalone section), receipt, history by DNI and discipline.
- [x] T5 — Member record section and revenue/Arqueo inclusion.

## Progress
- 2026-11-30: exploration done (disciplines, receipts, revenue and Arqueo, Cobros, members, audit, PDFs). Feature document created.

- 2026-11-30: T1 done (route: delegated direct writer), commit `040b899` `feat(disciplines): set the trial class price and limit per discipline`. 17 files, +489/−40 (mostly tests).
  - RED: 25 backend and 22 frontend failures (create/update, defaults, bounds, 403, audit fields, old record read, form prefill/validation/payload).
  - GREEN: `trialClassPrice` omitted when unset (API returns it absent; an update without it clears it; the form sends `null` when empty); `trialClassLimit` 1–10, 2 when absent, filled on read without rewriting the file; form step 3 "Clase de prueba"; seed disciplines got demo prices of 2,500–3,500 and limit 2.
  - Writer checks: backend 1605/1605 plus `tests/database` 4 passed, 20 skipped; both typechecks clean; frontend run in 4 chunks covering every file, 978/978 (one whole-suite run hung for over 10 minutes, possibly from leftover vitest processes; not confirmed on base).
  - Parent spot check: backend `tests/disciplines` 87/87; frontend `src/features/disciplines` 70/70.
  - Not done: the values are not shown in the discipline table or detail; no browser check.

- 2026-11-30: the user confirmed all ten proposed rules. T2 started (route: delegated direct writer; new module, store, routes, audit, receipt allocator; 2+ non-trivial files).

- 2026-11-30: T2 done (route: delegated direct writer), commit `9209bd0` `feat(payments): charge trial classes by DNI with a shared receipt series`. 32 files, +1239/−15 (about 55% tests): new module, over the heuristic, not split.
  - RED: service and API test files failed at import; audit label, backup source and path tests failed. Types, the JSON repository and the receipt series were written before their tests (those tests were green on first run). A mutation check (non-serializing `exclusive`) made the concurrency tests fail.
  - GREEN: `modules/trialclasses` with `trial-classes.json` (env `TRIAL_CLASSES_FILE`, in the backup sources); `POST /api/payments/trial-classes`, `POST .../:id/annul` (`payments:annul`), `GET .../?dni=&disciplineId=`, `GET .../:id`; limit and write in one mutate; idempotent `requestId` (201, replay returns the record, other body 409); shared receipt series `backend/src/shared/receipt-series.ts` (in-process lock; multi-process risk documented); audit `trial_class` labelled "Clase de prueba N.º n", no personal data; `TrialClassSource` wired in `server.ts`, not consumed yet.
  - Writer checks: backend 1710/1710 plus `tests/database` 4 passed, 20 skipped; both typechecks clean; frontend audit tests 35/35.
  - Parent spot check: backend `tests/trialclasses tests/shared tests/payments/payment.service.test.ts` 128/128.
  - Rule 7 (prefill the name from a member) is left to T4 in the UI; the backend never reads members.

- 2026-11-30: T3 done (route: delegated direct writer), commit `143b966` `feat(payments): print the receipt of a trial class`. About 240 lines with tests.
  - RED: the new receipt test file failed at import. GREEN: `GET /api/payments/trial-classes/:id/receipt.pdf` (payments:read, 404 unknown), "Comprobante de clase de prueba" with name, DNI, discipline, teacher, amount, method, "Cobrado por" (user name; omitted if not found), ANULADO with reason. REFACTOR: one shared `renderLayout` in `receipt.pdf.ts`; existing receipt tests unchanged.
- 2026-11-30: T4 done (same writer), commit `48a4483` `feat(payments): charge and list trial classes in Cobros`. About 1,130 lines (about 40% tests): over the heuristic, not split.
  - RED: 4 new PaymentsView tests failed; the TrialClassesView and format test files failed at import. The API module and types were written before their tests.
  - GREEN: tabs "Cobros a socios" / "Clases de prueba"; entry buttons from "no member found" and from a found member (name prefilled, rule 7); form with only priced active disciplines, confirmation with the total, receipt number and PDF after charging; request id kept on a network retry; Spanish errors; history filtered by DNI and discipline with annulment for the head secretary.
- Writer checks: backend 1722/1722 plus `tests/database` (one earlier run had the known `audit.coverage` timeout, passing alone); frontend 1013/1013 in one whole run; both typechecks clean.
- Parent spot check: backend `tests/trialclasses tests/payments/receipt.pdf.test.ts` 92/92; frontend `src/features/payments` 105/105.
- Not done: browser check (no session in the browser pane); mobile and print styling unchecked.

- 2026-11-30: the user told Joaquín before T5 touched the revenue report.
- 2026-11-30: T5 done (route: delegated direct writer).
  - `4384464` `feat(reports): count trial class income in the revenue report and the cash count` (about 330 lines). RED: new `trial-income.test.ts` 9/9 failing, plus two frontend label tests. GREEN: `INCOME_CONCEPTS` adds `trialClass`; `IncomeEntry.memberId` optional with `payer`; `createTrialClassIncomeSource` and `combineIncomeSources` wired in `server.ts`; annulled trial classes add nothing; the Arqueo snapshot validation accepts the new concept; the teacher settlement ignores trial income (tested).
  - `3472e1e` `feat(members): show the trial classes of the member's DNI` (+178/−1). RED: 3 of 4 new tests failing. GREEN: "Clases de prueba" section in the member record (hidden when none; a failed read shows one line). Two member-screen test stubs now answer the trial-class URL with `[]`.
- Writer checks: backend 1731/1731 plus `tests/database` 4 passed, 20 skipped; frontend 1019/1019 in one run; both typechecks clean.
- Parent spot check: backend `tests/reports tests/cashcount` 104/104; frontend member detail, cashcount and reports 100/100.
- Not done: browser check; mobile and print styling. The trial-class line in the teacher settlement is Joaquín's follow-up (fields and port listed in `docs/team-handoff.md`).

## Next step
Feature complete on `manu`. Push and PR are the user's decision.
