# Rentals

## Objective
Record rental charges of club spaces per tenant and month (RF-16), with a numbered receipt, a section to manage and charge tenants, a Cobros tab for rentals paid by bank transfer, and rentals counted in the revenue report and the Arqueo.

## Sources
- RF-16 (Modelo PDF p5): "Registrar el cobro de alquileres de espacios por inquilino y mes." Drawn as optional for phase 1; the owners put it in scope on 2026-11-25 (`docs/team-handoff.md`).
- Informe de Relevamiento: actor "Inquilino" (p4: buffet, escuelas, gimnasio, estética); CU-17 "Cobrar alquiler de espacios" (p13: the tenant pays, mostly by transfer; a receipt is issued and entered in the "Alquileres" column; consolidated per tenant and month in RESUMEN); RN-13 (p15: transfer is accepted mainly for rentals); §8 data model (p17: "Inquilino, espacio, importe mensual").
- RF-13, RF-14, RF-15, RF-17, RF-18, RF-27, RNF-07, RNF-08 apply.
- Owner answers: in Cobros, a form to record money received by bank transfer for rentals; transfers cannot be matched automatically (Banco Macro account).

## Decided (proposed rules, all confirmed by the user on 2026-11-30)
1. Spaces: an editable list (name, active), managed by the head secretary.
2. Tenants: name required; contact and CUIT/DNI optional; not members; managed by the head secretary.
3. Agreements: tenant + space + monthly amount. When charging, the amount comes from the agreement and can be corrected.
4. No rent debt: only the charge is recorded; nothing is owed.
5. One receipt per tenant, space and month; two months are two receipts.
6. Payment methods: the same four as member payments.
7. Receipt numbered in the shared series (members and trial classes), PDF "Comprobante de alquiler".
8. Annulment by the head secretary only, with a reason; never deleted.
9. Cobros gets an "Alquileres" tab for transfers: method fixed to transfer, optional bank reference and optional transfer date. No automatic matching.
10. Rentals appear in the revenue report and the Arqueo as concept "Alquileres"; a transfer does not change the expected cash, cash does; rentals never enter the teacher settlement.

## Constraints
- TDD: ON. Source: `odd/tasks/payments.md` (money-handling modules). Runner: Vitest per package, plain `pnpm --filter <package> test`.
- The revenue report is Joaquín's area: adding the "Alquileres" concept there is coordinated like the trial class concept.
- Delivery: work-unit commits on `manu`; push and PR are the user's decision.

## Tasks
- [x] T1 — Backend domain: spaces, tenants, agreements (catalogs, head secretary), rental charge and annulment, shared receipt series, idempotent `requestId`, audit, backup source. Route: delegated direct writer (new module; 2+ non-trivial files).
- [x] T2 — Backend money flow and PDF: rental income source, concept `rental` in the revenue report and the Arqueo, receipt PDF. Route: same writer, separate commit.
- [x] T3 — Frontend "Alquileres" section: manage spaces, tenants and agreements; charge form; history with annulment. Route: delegated direct writer.
- [x] T4 — Frontend Cobros "Alquileres" tab for transfers, the "Alquileres" label in reports and Arqueo, docs. Route: same writer, separate commit.

## Progress
- 2026-11-30: exploration done (both PDFs, receipts, revenue and Arqueo, audit, permissions, trial class pattern, expenses). `manu` fast-forwarded to `main` (`87f67f8`). Feature document created.

- 2026-11-30: T1 done (route: delegated direct writer), commit `15dcfde` `feat(rentals): manage spaces, tenants and agreements and charge rentals`. 33 files, +1927/−16 (about 60% tests): over the heuristic, not split.
  - RED: the rentals test files failed at import; audit label, paths, backup sources and permissions tests failed. Types, the repository and validation were written before their tests.
  - GREEN: `modules/rentals`, one `rentals.json` (`RENTALS_FILE`, in the backup sources) with spaces, tenants, agreements and charges; `/api/rentals` behind `payments:read`; catalogs need the new `rentals:manage` (head secretary); charges `payments:collect`, annul `payments:annul`; amount defaults to the active agreement; one non-annulled charge per tenant, space and month; transfer reference and date only for transfers; period 12 months back to 3 ahead; shared receipt series as the third source; audit types `rental_space`, `rental_tenant`, `rental_agreement`, `rental` with ids and field names only.
- 2026-11-30: T2 done (same writer), commit `b37d37f` `feat(rentals): count rentals in the revenue report and print their receipt`. 17 files, +569/−16.
  - RED: 12 new tests failed (`createRentalIncomeSource is not a function`), the receipt test file failed at import, 2 frontend tests failed.
  - GREEN: concept `rental` ("Alquileres") in the revenue report and the Arqueo (cash raises expected cash, transfer does not); teacher settlement ignores rentals (tested); receipt PDF "Comprobante de alquiler"; the revenue receipts list says "(alquiler)" instead of "(clase de prueba)" for rentals.
- Writer checks: backend 2010/2010 plus `tests/database` 4 passed, 20 skipped; both typechecks clean; frontend reports, cashcount, audit and auth 123/123. `audit.coverage.test.ts` got a 30 s timeout on its two loop-all-scenarios tests after a load timeout.
- Parent spot check: backend `tests/rentals tests/reports tests/cashcount tests/shared` 247/247.

- 2026-11-30: T3 done (route: delegated direct writer), commit `5b769a2` `feat(rentals): manage tenants, spaces and agreements and charge rentals in Alquileres`. 24 files, +2288/−3 (about 60% tests): over the heuristic, not split.
  - RED: the three new rentals test files failed at import; sections and App navigation tests failed.
  - GREEN: section "Alquileres" at `/alquileres` after Cobros (`payments:read`) with tabs Cobrar, Historial, Inquilinos, Espacios, Convenios; Cobrar needs `payments:collect`; catalogs read-only without `rentals:manage`; month select 12 back to 3 ahead; deactivate and reactivate without confirmation (reversible).
- 2026-11-30: T4 done (same writer), commit `6f2a40b` `feat(payments): record rental transfers from Cobros`. 5 files, +138/−9.
  - RED: 5 new PaymentsView tests failed. GREEN: third Cobros tab "Alquileres" reusing the charge panel with the method fixed to transfer, and a "Ver alquileres" link. `docs/team-handoff.md` marks RF-16 and rental transfers implemented and Manu's item 5 done.
- Writer checks: both typechecks clean; the frontend in chunks covering all 108 test files, all green. Expectations changed: sections lists include `rentals`; Caja numbering in `App.caja.test.tsx` moved from 04/05 to 05/06.
- Parent spot check: frontend `src/features/rentals`, `PaymentsView.test.tsx` and `src/layouts` 162/162.
- Not done: browser check.

## Next step
Feature complete on `manu`. Push and PR are the user's decision.
