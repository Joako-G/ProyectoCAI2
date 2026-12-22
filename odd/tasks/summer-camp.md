# Summer camp (colonia de vacaciones)

## Objective
Enroll and charge the children of the club's summer camp, most of them non-members and minors, without creating a member: season and tariffs, enrollment with the paper form's data, a separate medical record that is deleted when the season ends, authorized pick-up persons, a numbered receipt, and the income in the cash count and the revenue report.

## Problem
Today the camp lives in the seasonal Excel (sheet and column COLONIA) and was left out of the historical import. A `members` row means a socio (member number, social fee, debt notices, entrance and face access), so camp children cannot be stored there. Payments require a `member_id`.

## Sources
- Informe de Relevamiento, CU-18 "Inscribir en colonia de vacaciones" (AS-IS, Secretaría): charge the camp from December to February; turno mañana / tarde; mes completo or 15 días. Its open questions ("¿son socios?", "¿forma parte de la Fase 1?") are answered below.
- The Modelo del Sistema has no RF for the camp. The rules below are the owners' decision (club secretary, 2026-12-22, by WhatsApp) and must be added to the approved source when the PDFs are revised. Related approved requirements: RF-14 (numbered printable receipt), RF-17 (cash count), RF-18 (revenue by concept), RNF-09 (minors' personal data under Ley 25.326, consent recorded), RNF-13 (tariffs are parameters, not code).
- The club's paper form "Colonia de Vacaciones 2025-2026" and the season flyer (both shared by the secretary on 2026-12-22).
- Pattern followed: `odd/tasks/trial-class.md` (a non-member record, shared receipt series, income source in reports and cash count).

## Rules agreed with the owners (2026-12-22)
1. Camp children are not members. A member may attend; the enrollment is then linked to the member by DNI.
2. Season: from 14 December through February, Monday to Friday. Turno mañana 8:30–12:30, turno tarde 14:00–18:00.
3. One turno per enrollment; no child attends both. The price does not depend on the turno.
4. Modalities and prices: quincena $120.000, mes completo $220.000.
5. Discounts, fixed: member −$20.000 (both modalities), Colegio de Arquitectos agreement −20%, cash payment −$5.000. At most ONE discount per enrollment; they never stack.
6. No limit of children per turno.
7. Enrollment data (paper form): full name, DNI, birth date, address, phones (own, father, mother), email.
8. Medical record (paper form): blood group and factor; allergic (yes/no, to what); asthmatic; epileptic; heart condition (which); joint or bone condition (which); eating disorder (which); health recommendations; medication (which); signed by the parent or guardian (signature and printed name).
9. Pick-up: only the parents. Any other person must be written on the enrollment with name, DNI and relationship.
10. The medical record is deleted as soon as the camp season ends.

## Proposed defaults (accepted by the user with the plan, 2026-12-22)
- D1 — Only the medical record is deleted at season end; the enrollment and its payment stay (payments are append-only and feed the cash count and reports, RNF-08).
- D2 — One payment at enrollment for the whole modality; no installments, no surcharge.
- D3 — "Mes completo" covers 30 days from the start date; "quincena" covers 15 days. The secretary types the start date.
- D4 — Medical data is personal data of minors and health data (sensitive under Ley 25.326): a separate capability to read it, the guardian's consent recorded on the enrollment, never in audit entries, logs or receipts.
- D5 — DNI uses the members rule (7–8 digits, dots and spaces stripped) and is required, as on the paper form.

## Scope
- In: backend module `modules/camp`, frontend feature `features/camp`, migrations, capabilities, receipt PDF, income source, printable list per turno, medical record purge.
- Out: importing the current season's Excel COLONIA sheet (not requested), teacher settlement for the camp, WhatsApp notices, face/entrance access for camp children.

## Constraints
- TDD: ON. Source: project convention (`odd/tasks/trial-class.md`, `odd/tasks/media-cuota-proration.md`). Runner: Vitest per package — `corepack pnpm --filter @club-socios/backend test`, `corepack pnpm --filter @club-socios/frontend test` (plain `pnpm --filter <package> test` if corepack fails), plus each package's typecheck.
- Delivery: work-unit commits directly on `manu` (user preference: no feature branches). Push and PR are the user's decision. Forecast: about 3,000 authored lines with tests, over the 400-line heuristic; the slices below are the review units.
- Conventions: `docs/AI-CODING-GUIDE.md` (feature-first layout, routes → service → repository with a `pg-` adapter, capabilities via `requireCapability`, code in English, UI copy in Spanish).

## Tasks
- [x] T1 — Season and tariffs: a camp season (start, end, quincena price, month price, member discount amount, agreement discount percent, cash discount amount) stored and editable through the API and a settings screen; capability to manage the camp.
- [ ] T2 — Enrollment (backend): child data, turno, modality, start date (end computed), optional member link by DNI, authorized pick-up persons, guardian consent; medical record in its own table behind a separate read capability; audit without personal data.
- [ ] T3 — Charge and receipt: one discount at most, price snapshot, shared receipt series, idempotent request id, annulment with a reason, receipt PDF, "Colonia" income in the revenue report and the cash count.
- [ ] T4 — Screens: enrollment form mirroring the paper form, list of enrollees, detail (medical record only with the capability), charge from the detail.
- [ ] T5 — Printable list per turno with the authorized pick-up persons.
- [ ] T6 — Medical record purge when the season ends (scheduled) plus a manual action; audited without personal data.

## Progress
- 2026-12-22: owners' answers collected; exploration done (requirements, members, trial classes, payments, reports). Feature document created.
- 2026-12-22: T1 done (route: delegated direct writer). Backend `modules/camp` (`GET`/`PUT /api/camp/season`, migration `209_create_camp_season.sql`, one row, absent row reads as the default season 2026-12-14 to 2027-02-28 with the agreed prices), capabilities `camp:read` and `camp:manage` for both secretary roles, audit entity `camp_season` (changed field names only), frontend `features/camp` with the "Colonia" section at `/colonia`.
  - RED observed: backend camp suites failed to load (no module), the `camp:read` permission and `camp_season` audit label tests failed; frontend camp suites failed to resolve their imports and the `camp` section test failed.
  - GREEN observed: backend `test` 173 files / 2704 tests and `tests/database` 5 files / 24 tests passed; frontend `test` 127 files / 1389 tests passed; both typechecks passed. `corepack pnpm` refuses this repository (ERR_PNPM_BAD_PM_VERSION), so plain `pnpm` was used.
  - Not done: no manual check in a running application. `camp:medical` is left to T2.

## Next step
T2.
