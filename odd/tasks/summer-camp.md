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
11. Minimum age: 5 completed years on the day of the enrollment, no maximum (user's decision, 2026-12-29).
12. No period goes past the season end: it is cut there and keeps the full price of the modality (user's decision, 2026-12-29).
13. Modalities: also by the week, 7 days for $70.000, charged in full even when fewer days are left (user's decision, 2026-12-29).
14. The club edits the prices and discounts in Temporada: it adds, changes and removes them. A price covers a number of calendar days, the calendar month, or each day from Monday to Friday up to a last day the secretary picks. A discount is an amount or a percentage, for anyone, for members or for cash; still one per enrollment (user's request, 2026-12-29).
15. The camp receipt is sent to a parent by WhatsApp like the members' one (user's request, 2026-12-29).
14. The start date must be a day from Monday to Friday (user's decision, 2026-12-29).
15. The quincena is 15 calendar days, weekends included; the mes completo lasts until the last day of the calendar month it starts in (the club's answer through the user, 2026-12-29).

## Proposed defaults (accepted by the user with the plan, 2026-12-22)
- D1 — Only the medical record is deleted at season end; the enrollment and its payment stay (payments are append-only and feed the cash count and reports, RNF-08).
- D2 — One payment at enrollment for the whole modality; no installments, no surcharge.
- D3 — (replaced for the month by answer 15) "Mes completo" covers 30 days from the start date; "quincena" covers 15 days. The secretary types the start date.
- D4 — Medical data is personal data of minors and health data (sensitive under Ley 25.326): a separate capability to read it, the guardian's consent recorded on the enrollment, never in audit entries, logs or receipts.
- D5 — DNI uses the members rule (7–8 digits, dots and spaces stripped) and is required, as on the paper form.
- D6 — The member discount applies only when the linked member is active at the time of the charge (accepted by the user, 2026-12-23).
- D7 — Once an enrollment has a live (not annulled) charge, its modality and dates can no longer be changed; annulling the charge unlocks them (accepted by the user, 2026-12-23).

## Scope
- In: backend module `modules/camp`, frontend feature `features/camp`, migrations, capabilities, receipt PDF, income source, printable list per turno, medical record purge.
- Out: importing the current season's Excel COLONIA sheet (not requested), teacher settlement for the camp, WhatsApp notices, face/entrance access for camp children.

## Constraints
- TDD: ON. Source: project convention (`odd/tasks/trial-class.md`, `odd/tasks/media-cuota-proration.md`). Runner: Vitest per package — `corepack pnpm --filter @club-socios/backend test`, `corepack pnpm --filter @club-socios/frontend test` (plain `pnpm --filter <package> test` if corepack fails), plus each package's typecheck.
- Delivery: work-unit commits directly on `manu` (user preference: no feature branches). Push and PR are the user's decision. Forecast: about 3,000 authored lines with tests, over the 400-line heuristic; the slices below are the review units.
- Conventions: `docs/AI-CODING-GUIDE.md` (feature-first layout, routes → service → repository with a `pg-` adapter, capabilities via `requireCapability`, code in English, UI copy in Spanish).

## Tasks
- [x] T1 — Season and tariffs: a camp season (start, end, quincena price, month price, member discount amount, agreement discount percent, cash discount amount) stored and editable through the API and a settings screen; capability to manage the camp.
- [x] T2 — Enrollment (backend): child data, turno, modality, start date (end computed), optional member link by DNI, authorized pick-up persons, guardian consent; medical record in its own table behind a separate read capability; audit without personal data.
- [x] T3 — Charge and receipt: one discount at most, price snapshot, shared receipt series, idempotent request id, annulment with a reason, receipt PDF, "Colonia" income in the revenue report and the cash count.
- [x] T4 — Screens: enrollment form mirroring the paper form, list of enrollees, detail (medical record only with the capability), charge from the detail.
- [x] T5 — Printable list per turno with the authorized pick-up persons.
- [x] T6 — Medical record purge when the season ends (scheduled) plus a manual action; audited without personal data.

## Progress
- 2026-12-22: owners' answers collected; exploration done (requirements, members, trial classes, payments, reports). Feature document created.
- 2026-12-22: T1 done (route: delegated direct writer). Backend `modules/camp` (`GET`/`PUT /api/camp/season`, migration `209_create_camp_season.sql`, one row, absent row reads as the default season 2026-12-14 to 2027-02-28 with the agreed prices), capabilities `camp:read` and `camp:manage` for both secretary roles, audit entity `camp_season` (changed field names only), frontend `features/camp` with the "Colonia" section at `/colonia`.
  - RED observed: backend camp suites failed to load (no module), the `camp:read` permission and `camp_season` audit label tests failed; frontend camp suites failed to resolve their imports and the `camp` section test failed.
  - GREEN observed: backend `test` 173 files / 2704 tests and `tests/database` 5 files / 24 tests passed; frontend `test` 127 files / 1389 tests passed; both typechecks passed. `corepack pnpm` refuses this repository (ERR_PNPM_BAD_PM_VERSION), so plain `pnpm` was used.
  - Not done: no manual check in a running application. `camp:medical` is left to T2.
  - Commit `2098a16` `feat(camp): set the summer camp season and its tariffs` (40 files, +964/−6; over the heuristic because of tests and this document). Parent spot check: backend `tests/camp` 22/22.
  - Review: assessed high risk (`permissions.ts`); the user did not take the review and moved on to T2 (2026-12-23). No review record.
  - Note: both secretary roles get `camp:manage`, so either can change the camp tariffs, unlike pricing (`config:manage`, head secretary only). Confirm with the owners if tariffs should be head-secretary only.
- 2026-12-23: T2 done (route: delegated direct writer). Migration `210_create_camp_enrollments.sql` (`camp_enrollments`, `camp_medical_records` with cascade delete), API under `/api/camp/enrollments` (list with `turno`, `modality`, `date`, `from`, `to`, `dni` filters; create; get; update; `GET`/`PUT /:id/medical`), audit entities `camp_enrollment` and `camp_medical_record` with their backend and frontend labels. No UI.
  - End date: inclusive, the start day is day one (quincena = start + 14 days, mes = start + 29). Only the start date must be within the season, so an enrollment near the end of February ends after it.
  - Capability `camp:medical` (read and write the medical record) for both secretary roles, like `camp:read`.
  - One enrollment per DNI per overlapping period, whatever the turno, checked under a per-DNI advisory lock. No cancel or delete was added (optional in the task).
  - The guardian consent (signed paper form: name and date, plus who recorded it) is required on creation and never overwritten. `memberId` is a snapshot without a foreign key; it matches a member of any status and follows a corrected DNI.
  - Medical data: never in audit values, lists or errors; responses are `no-store`; the camp repositories strip the database driver's row detail before an error can be logged.
  - RED observed: the camp and pg suites failed to load (missing modules), the `camp:medical` permission test and the frontend audit label test failed. The backend audit label test failed only because the database was down then, so its RED was not observed on its own.
  - GREEN observed: backend `test` 177 files / 2786 tests and `tests/database` 5 files / 24 tests; frontend `test` 127 files / 1390 tests; both typechecks passed (plain `pnpm`).
  - Not done: no manual check in a running application.
  - To confirm with the owners: mes completo started late in February runs past the season; a mistaken enrollment can be corrected but not cancelled.
- 2026-12-23: T3 done (route: delegated direct writer). Migration `211_create_camp_charges.sql`, API under `/api/camp/charges` (list with `enrollmentId`, `dni`, `from`, `to`; get; create; `POST /:id/annul`; `GET /:id/receipt.pdf`), income concept `camp` ("Colonia") in the revenue report and the cash count, audit entity `camp_charge` named by receipt number. No charge screen (T4).
  - Route shape: its own collection like the trial classes, since a charge has its own id, receipt and annulment. "By enrollment" is `?enrollmentId=`.
  - Capabilities: `camp:read` to read, plus `payments:collect` to charge (both secretary roles) and `payments:annul` to annul (head secretary), the same as the other charges. No new capability.
  - The request names the discount (`none`, `member`, `agreement`, `cash`); price, discount amount and date are decided by the service. The agreement percentage is rounded half up (`floor((price * percent + 50) / 100)`), like the proration rule. A discount that leaves less than $1 is refused.
  - D6: the member discount needs the enrollment's `memberId` and that member `active` at charge time. A child who became a member after enrolling has no link until the enrollment's DNI is corrected.
  - D7: `PUT` on an enrollment answers 409 when modality or start date change while a live charge exists; the charge and the update lock the same enrollment row. Turno, DNI, name and the other fields stay editable, and the receipt keeps the values it was charged with.
  - The income entry's month is the month the camp starts; its date is the day it was charged. A receipt discount line prints as "- $ 20.000".
  - RED observed: the new charge suites, the route matrix and the audit coverage failed to load (missing modules); the camp income tests, the audit label test and three frontend label tests failed.
  - GREEN observed: backend `test` 182 files / 2850 tests and `tests/database` 5 files / 24 tests; frontend `test` 127 files / 1393 tests; both typechecks passed (plain `pnpm`).
  - Over the 400-line heuristic: a new table with its module, receipt and income source, most of it tests.
  - Not done: no manual check in a running application; no preview endpoint for the amount (T4 can compute it from the season).
- 2026-12-23: T4 done (route: delegated direct writer). Frontend only: `/colonia` has the tabs "Inscriptos" (default) and "Temporada"; list with turno, modality, DNI and "Activos hoy" filters; new and edit form mirroring the paper form; detail with the medical record and the charge (discount, method, breakdown, confirmation, receipt PDF, annulment, annulled history).
  - Navigation stays inside the section (component state), like Socios; no new URLs.
  - "Cobrado" comes from one unfiltered `GET /api/camp/charges` mapped by enrollment. It is not limited to the season range, because `from`/`to` select by charge date and a charge can precede the season.
  - The amount and end date are computed in the client with the backend rules; the server still decides the charge. The member discount is offered whenever there is a `memberId`; the server rejects an inactive member.
  - `camp:medical` added to the frontend capabilities; without it the medical record is not mounted or fetched. Each yes/no of the medical record starts unanswered and must be answered.
  - RED observed: 7 of the 8 camp test files failed (missing modules, no tabs). GREEN observed: frontend `test` 133 files / 1425 tests, `typecheck` and `build` passed (the build keeps a chunk size warning). Backend untouched, its suite not run.
  - About 2,200 changed lines, over the heuristic: four screens with their validation, most of the rest tests.
  - Not done: no check in a running application (browser).
  - Commit `e71ca77`.
- 2026-12-23: browser check of T1–T4 (parent, local dev database, head secretary account): migrations 209–211 applied on start; enrollment created with a pick-up person (end date 04/01 → 18/01 shown and stored); medical record validation (allergy detail required) and save; charge preview for agreement (−$24.000, total $96.000) and cash (−$5.000, total $115.000); confirmation, receipt N.º 1, PDF served (200, `application/pdf`); modality and start date disabled with a live charge; annulment with a reason, annulled history shown, fields unlocked; list shows the enrollee. Test data left in the local database: enrollment "Tomás Prueba" (DNI 50123456) and annulled receipt N.º 1.
  - Found: in the list filters the "Activos hoy" checkbox renders as a large box overlapping the modality select (narrow pane, about 726 px). Clicking the active "Inscriptos" tab while editing does not return to the list.
  - Not checked: secretary and teacher roles, member discount with a real member, mobile layout.
- 2026-12-23: both findings fixed (route: inline, parent; one component and one stylesheet). Pressing the open tab remounts its panel, so "Inscriptos" goes back to the list (filters reset). The list filters wrap (`camp-filters`), the selects can shrink, and the "Activos hoy" checkbox undoes app.css's 49px `form input`.
  - RED observed: new `CampView` test "goes back to the list when Inscriptos is pressed while a form is open" failed. GREEN: `src/features/camp` 8 files / 44 tests; frontend `typecheck` passed. Whole frontend suite not rerun (one component and CSS changed).
  - Browser: filters render in one row at 1280 px and wrap at about 726 px with no overlap; the tab returns from the new-enrollment form to the list.
- 2026-12-23: T5 done (route: delegated direct writer). Frontend only: "Imprimir listado" in "Inscriptos" opens the list of one turno on one date (default today in the club, turno from the list filter or mañana), from the existing `GET /api/camp/enrollments?turno=&date=`, which already selects the active enrollments and orders them by last and first name.
  - Technique: browser print (`window.print()`) with the report sheet of the padron (letterhead, print stamp, page numbers, `report-print.css`), the closest list precedent; the server PDF library is only used for receipts.
  - Columns: apellido y nombre, DNI, phones, authorized persons ("Solo los padres" when none) and Firma, as the padron. No medical data, address or birth date.
  - RED observed: the 6 new screen tests failed (no "Imprimir listado" button) and the utils test failed to resolve its module. GREEN observed: frontend `test` 135 files / 1435 tests and `typecheck` passed. Backend untouched, its suite not run.
  - Not done: no check in a running application (browser or print preview).

- 2026-12-23: browser check of T5 (parent): "Imprimir listado" opens the list; turno mañana on 05/01/2027 shows "Prueba, Tomás", DNI, the mother's phone, the pick-up person and the signature column, with the title "Colonia de vacaciones — Turno mañana (8:30 a 12:30)" and the count; turno tarde shows "No hay inscriptos en ese turno para esa fecha.". No medical data shown. The print dialog itself (A4 fit, no blank page) was not opened.
- 2026-12-23: T6 done (route: delegated direct writer). Migration `212_add_camp_medical_purge.sql` (`camp_enrollments.medical_purged_at`), `POST /api/camp/season/medical-purge` (`{ "confirm": true }`, answers `{ count }`), a daily scheduler, audit entity `camp_medical_purge`, "Fichas médicas" in the "Temporada" tab and a notice in the enrollment detail.
  - Scope: enrollments whose start date is within the saved season. Only those that had a record are deleted and marked; a marked enrollment refuses a new record (409). Enrollments and charges are untouched (D1).
  - Scheduling: as the deregistration checks, at server start and then every 24 hours; it purges only when the club's today is after the season's end date, so it can lag the end by up to a day, and a server that was off purges at its next start.
  - The manual action is allowed at any time, with the confirmation. It needs both `camp:manage` and `camp:medical` (both secretary roles hold them).
  - Audit: only a purge that deleted something leaves an entry (action `delete`); its id is `<season start>_<count>`. The scheduler's actor is the new fixed `system` ("Sistema", "Automático"). No names, DNIs or health data.
  - RED observed: 13 backend tests failed and the scheduler suite failed to resolve its module; 9 frontend tests failed. GREEN observed: backend `test` 185 files / 2870 tests and `tests/database` 5 files / 24 tests; frontend `test` 136 files / 1445 tests; both typechecks passed (plain `pnpm`).
  - Not done: no check in a running application (browser); a dev backend must be restarted to apply migration 212.
  - Limitation: database backups made before a purge still contain the medical records; they follow the backup retention (noted in `docs/backup-restore.md`). Backup code is unchanged.
  - To confirm with the owners: if the season dates are replaced by the next season's before the purge ran, the old records are not selected by it; a "mes completo" started late in February runs past the season end, so its record is deleted while the child still attends; after an early manual purge the detail still says the record was deleted "al terminar la temporada".

- 2026-12-23: browser check of T6 (parent): the dev backend restart applied migration 212 only; "Temporada" shows "Fichas médicas" with the warning and "Confirmar borrado"; confirming reported "Se borró 1 ficha médica." (the local test record); the enrollment detail shows "La ficha médica se borró al terminar la temporada (23/12/2026)." with no load button; the audit lists "Borrado de fichas médicas de colonia (temporada desde el 14/12/2026): 1 ficha" with no name, DNI or health data. Parent spot check: backend `tests/camp` 12 files / 108 tests.
  - Seen: after an early manual purge the detail still says "al terminar la temporada" (already listed as an open point).

- 2026-12-29: enrollment form validation (route: inline, parent). Reported as "an enrollment is not saved": a wrong field above the visible part of the form made "Guardar inscripción" look dead. A complete form did save.
  - A refused save now focuses the first wrong field; each field is checked when it is left; optional fields say "(opcional)" and a line on top explains the rest.
  - Rule 11 in the backend and the form. On an edit the age is checked only when the birth date changes. Names (child, authorized persons, guardian) need letters and no digits.
  - RED observed: 3 focus tests, then 4 backend and 5 frontend tests. GREEN observed: backend camp suites 13 files / 122 tests, frontend `src/features/camp` 11 files / 68 tests, both typechecks.
  - Browser check on a throwaway database: 4 years refused, exactly 5 accepted, errors on leaving a field, focus on the first error, saved enrollment opens its detail.

- 2026-12-29: the medical record is the second step of a new enrollment (route: inline, parent), so it no longer has to be opened from the list. Frontend only.
  - The enrollment is saved at the end of step 1: a failed or postponed record ("Cargar después") never loses it nor enrolls twice. Both ways end in the detail, where the charge is. Without `camp:medical` there is a single step.
  - "Firmado por" starts with the guardian of the consent and can be changed. No answer is assumed. The form uses two columns, marks the optional data and focuses its first error.
  - RED observed: the 3 new flow tests. GREEN observed: frontend `src/features/camp` 11 files / 71 tests and typecheck.
  - Browser check on a throwaway database: enrollment, record with an allergy (detail required), saved, shown in the detail.
  - Not done: the list does not say which children have no medical record.

## Next step
Feature complete on `manu`; push and PR are the user's decision.

- 2026-12-29: redesign of the Colonia screens (route: inline, parent). Frontend only.
  - List: four figures that are also filters (today, each turno, not charged), search by name or DNI as it is typed, and each stay drawn over the season with a mark on today. It loads once and filters in the browser.
  - Below 680px of card width each row becomes a tile (container query, since the sidebar takes room on a tablet).
  - Detail: data in groups with the charge beside it. The forms use the same desk style as the member enrollment.
  - RED observed: 3 list tests, 2 view tests and the missing `camp-list` module. GREEN observed: camp and App navigation 13 files / 98 tests, and typecheck.
  - Browser check at 1440, 1024, 768, 375 and 320px without sideways scroll. The full frontend suite was not rerun.

- 2026-12-29: the end date is cut at the season end (route: inline, parent). Replaces the T2 rule that let a late enrollment end after the season.
  - Server: the end date of a new or changed period is the earlier of the modality's last day and the season end. When neither the modality nor the start date changes, the stored end date stays, even if the season changed afterwards.
  - A changed modality now also needs a start date within the current season; before, only a changed start date did.
  - Form: shows the cut end date and warns how many days are left and that the price is the full one. The charge is unchanged.

- 2026-12-29: modality "semana" and weekday start (route: inline, parent). Migration `213_add_camp_week.sql`: the modality checks accept `week`, and `camp_season` gets `week_price`.
  - The week price is set in Temporada like the other two, and a fixed discount must be smaller than each of the three prices.
  - A start date already stored on a weekend does not block correcting other data.
  - To confirm with the club: whether the days are counted as calendar days (today: 7, 15 and 30 with weekends), camp days or by calendar month; and whether the three discounts also apply to the week (today they do).

- 2026-12-29: the mes completo ends with its calendar month (route: inline, parent), no longer after 30 days. Stored enrollments keep their end date until their modality or start date changes.
  - The form says how many days are left when a month has already begun. The price does not change.
  - To confirm with the club: the price of a mes completo that starts late (today the full one; from day 18 of a 31-day month a quincena lasts longer and costs less), days lost to holidays or rain, discounts on the week, and whether the week is 7 days or Monday to Friday.

- 2026-12-29: configurable prices and discounts, receipt by WhatsApp, and redesigned forms (route: inline, parent). Migration `214_camp_configurable_tariffs.sql`: `camp_season` keeps two jsonb lists (`rates`, `discounts`) filled from the old columns, which are dropped.
  - The `modality` of an enrollment is the id of a price. Enrollments and charges keep the name of the price (and discount) they took, so removing or renaming one never changes an old record.
  - An enrollment whose price was removed keeps its period; it cannot be charged until another modality is chosen. A discount that leaves nothing to charge is shown disabled.
  - A price per day charges Monday to Friday between both dates; the club has not set an amount, so none comes by default.
  - `GET /api/camp/charges/:id/whatsapp` (`camp:read`) builds one link per parent's phone; the secretary downloads the PDF and attaches it by hand. The message carries no DNI, address or health data.
  - Browser check on a throwaway database at 1280 and 375 px: add a price per day, enroll, charge, WhatsApp steps, annul, roster and its print styles. It showed the WhatsApp steps staying on screen after annulling (two siblings with the same key), now fixed with a test. No message was sent and the print dialog was not opened.
