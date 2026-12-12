# Historical Excel import (RF-28)

## Objective
Load the club's income workbook ("ingresos 25-26") into the system and show it as a read-only historical lookup that matches the Excel: the same receipts, the same columns per month and the same totals.

## Sources
- RF-28 (Modelo PDF); owners (`docs/team-handoff.md`, "RF-28 Excel import"): required, as a read-only historical lookup, for the club's own use.
- Work split: item 5 of Joaquín's column. Done by Manu with Joaquín's agreement (user, 2026-12-09).
- User, 2026-12-11: the file is `ingresos 25-26 (2).xlsx`; "nos tiene que salir igual, super idéntico". "Identical" means the historical lookup, not the system's own income report.

## What the workbook holds (read 2026-12-11)
- 12 monthly sheets of receipts: `SEPT`, `OCTUBRE`, `NOV`, `DIC`, `ENERO`, `FEBRERO`, `MARZO`, `ABRIL`, `MAYO`, `JUNIO`, `JULIO`, `AGOSTO` (Sept 2025 to Aug 2026).
- Row 1 is the header of columns A–N. A receipt row has a receipt number (A), date (B), name (C), DNI (D), concept (E), rubro (F), phone or birth date (G), month paid (H), and the amounts plus the TOTAL in the following columns.
- The header changes by month. `DIC`, `ENERO` and `FEBRERO` add a `COLONIA` column after `INSCRIPCION/ PRUEBA`, which shifts the later columns one place (TOTAL lands in O). From `JUNIO`, `CELULAR` becomes `F NAC`.
- Between receipts there are daily subtotal rows, with no receipt number or name and with `SUM` formulas.
- Columns to the right of TOTAL hold scratch cash and bill counts. From `AGOSTO` they are `EFECTIVO`, `QR/DEBITO` and `TRANSFERENCIA RECIBIDA`.
- There are special rows: `ANULADO`, `SALDO REC …`, `VENTA ENTRADAS`, rentals. Concepts are free text and spelled many ways (`BASQ.M`, `BASQ M`, `BASQ,M`).
- Many values are formulas: receipt numbers (`=A2+1`) and totals (`=SUM(I2:M2)`). The cached values are what the club sees.
- Other sheets are not receipts: `ING X ACTIV`, `RESUMEN` (rents and expenses), `COLONIA`, filtered copies (`Hoja2`, `Hoja3`, `filtros ale`), `Hoja4` (jersey sizes), `Hoja5`, `Hoja6` and `Hoja7` (partial copies).

## Working assumptions (revisit if the owners object)
- Only the 12 monthly sheets are imported. The other sheets are summaries, copies or unrelated lists.
- Values are kept exactly as written: no concept normalization and no name fixes, because the lookup must match the Excel. Each sheet keeps its own header labels and column order (A to the TOTAL column).
- Daily subtotal rows are not stored. The screen recomputes them per date from the receipts. Decided by the user on 2026-12-11: where the Excel's own subtotal is wrong, the screen shows the correct sum, not the Excel's value.
- The scratch columns to the right of TOTAL are not imported.
- Formula cells take the cached value Excel shows.
- The lookup is read-only. No edits, and nothing is linked to members, payments or the receipt counter.
- Visibility follows the existing revenue-report permission.
- The workbook holds personal data (DNI, phones, birth dates of minors). The file is never committed. The import reads it from a path given on the command line.

## Acceptance
- For each monthly sheet, the receipt count and the sum of every money column equal the Excel's own values (receipt rows only, cached values). This is checked by an automated comparison against the real file and recorded here.
- The screen shows one month at a time with that sheet's columns and labels, daily subtotals recomputed from the receipts (they equal the Excel's subtotal rows except the 15 blocks where the Excel's own subtotal is wrong), and the month total. Search by name, DNI or receipt number.
- Re-running the import does not duplicate anything. `--dry-run` writes nothing and prints the per-sheet counts and totals.

## Constraints
- TDD: ON (`odd/tasks/members-abm.md`). Runner: Vitest per package, plain `pnpm --filter <package> test`. PostgreSQL tests need the Docker database.
- Migration range 200–299 (Joaquín's); next free number 206.
- Test fixtures are small synthetic workbooks built in the tests, never the club's file.
- Delivery: work-unit commits on `manu`; push and PR are the user's decision.

## Tasks
- [x] T1 — Backend: migration, workbook parser (pure, tested on synthetic workbooks), `import-history` command with `--dry-run` and an idempotent re-import, read-only API (months, rows of a month, search). Route: delegated direct writer.
- [x] T2 — Frontend: "Histórico" section (month tabs, that sheet's columns, daily subtotals, month total, search). Route: same writer, separate commit.
- [x] T3 — Import the real file locally, compare every month with the Excel (counts and totals), browser check, docs (`team-handoff.md` RF-28 row, work split item 5). Route: inline.

## Progress
- 2026-12-11: feature document created.
- 2026-12-11 T1 (route: delegated direct writer; commit: the one titled "feat(history): import the club's income workbook as a read-only history"): backend done. Migration `206_create_history.sql` (`history_months` with the sheet's own labels and column totals, `history_receipts` with the cells A..TOTAL as JSON plus typed search columns). Pure parser `history.parser.ts` (cached formula values, TOTAL found from the header, scratch columns ignored; subtotal, blank, numbering-only and repeated-header rows skipped; rows shifted one column detected). Command `pnpm --filter @club-socios/backend import-history -- <xlsx> [--dry-run]` (the dry run needs no database; the import replaces everything in one transaction). Read-only API under `/api/history` with `reports:read`: `GET /months`, `GET /months/:period`, `GET /search?q=`. Dependency added: `exceljs` 4.4.0 (none existed). TDD: RED observed first for the parser (module missing), then for the service and API (modules missing); GREEN: 37 tests in `tests/history` (parser, report, service, API over a fake repository). Typecheck passes.
- T1 NOT VERIFIED: the PostgreSQL suites did not run because Docker was not running. `tests/postgres/pg-history.repository.test.ts` is written but never executed, and the rest of the backend suite fails only with ECONNREFUSED 127.0.0.1:5432. Run `pnpm --filter @club-socios/backend test` with the Docker database up before relying on the repository.
- T1 dry run on the real file: 12 sheets, 5618 receipts (per-sheet counts and sums are recorded in T3). The 23 rows of NOV pasted one column to the right are read from their shifted place and kept as written; FEBRERO has 544 numbering-only rows and AGOSTO 38, skipped.
- Finding (T1): the club's own daily subtotal rows disagree with the sum of their receipts in 15 blocks across 7 sheets (typed values, and formulas whose range misses rows or points to another cell). The screen recomputes subtotals from the receipts, as assumed; decided by the user on 2026-12-11: show the correct sum.
- T1 commit: `d5a022d`.
- 2026-12-11 T2 (route: same delegated direct writer, separate commit; commit: the one titled "feat(history): show the historical receipts by month"): frontend done. Section "Histórico" at `/historico` (capability `reports:read`, listed right after Reportes) in `frontend/src/features/history/`: month tabs in workbook order, a table with the open sheet's own labels and column order, receipts grouped by date with a subtotal row per date and the month total at the end, and a search by name, DNI or receipt number across months that shows the month of each result and opens it. Read-only (only GET requests). TDD: RED observed first for the format utils and the view (modules missing); GREEN: 25 tests in `src/features/history`, plus the section and routing tests (`/historico` open for `reports:read`, forbidden without it, no request made). Full frontend suite: 117 files, 1211 tests passed (run alone). `tsc --noEmit` and `vite build` pass. Not checked in a browser yet (T3).

- 2026-12-12 T3 (route: inline), import and comparison: T1 is commit `d5a022d`, T2 is commit `dc11978`. Migration 206 applied and the real file imported into the dev database twice: 12 sheets, 5618 receipts both times, no duplicates.
- Comparison with the Excel (openpyxl, cached values, independent of the parser): all 79,529 imported cells. First run: 41 differences, because `exceljs` drops a formula result of 0 (annulled receipts lost their TOTAL 0) and a zero formatted as a date was read as 1899-12-30. Both fixed test first (RED: 2 failed; GREEN: 39 tests in `tests/history`). After the fix: 3 differences, two cells holding only a space and that zero date, now shown as a receipt without a date. Header labels are equal in the 12 sheets; the only row with text left out is the repeated header in NOV.
- Backend suite with the database up: the first run had 3 failures (two 5 s timeouts and a 409 in the disciplines and memberships API tests); the next full run, alone, passed: 20 + 2417 + 24.
- 2026-12-12 browser check (an isolated local copy of the app with a throwaway head secretary account, removed afterwards; same dev database): the 12 tabs show the same receipt count and month total as the Excel, DIC to FEB with their COLONIA column. Search by name, DNI and receipt number returns the same counts as the database, an unknown name says so, and "Ver en SEPT" opens the month. Fixed while checking: the search card left a large empty space, and the sideways scrollbar sat below hundreds of rows; the table now scrolls in its own box with its labels in view.
- Finding: 17 receipts have amounts but an empty TOTAL in the Excel (DIC 16, $ 474.500; MARZO 1, $ 15.000). They are kept as written, so the month TOTAL is lower than the sum of its columns, as in the Excel.
