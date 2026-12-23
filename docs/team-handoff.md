# Team handoff: club membership system

This is the shared, version-controlled project context for collaborators and coding assistants. The repository contains working features beyond the original authentication and administration screens, payments included; see the boundaries below. A folder alone does not imply that its behavior is implemented.

## Quick path

1. Open this repository as the working directory. Install with `pnpm install`; verify with the relevant package tests, `pnpm build`, and `pnpm typecheck`.
2. Follow [`AGENTS.md`](../AGENTS.md): read relevant current sections of both requirements PDFs under `docs/` first, then [`AI-CODING-GUIDE.md`](AI-CODING-GUIDE.md), then inspect the owning code and tests.
3. Read this handoff as the portable source of team context. For a manual, per-machine Engram save, follow [the PowerShell instructions](../.engram/README.md). Markdown is **not** imported into Engram automatically; do not import parent-project history.

To install the system on the club's PC, follow [`club-installation.md`](club-installation.md).

## Agreed boundaries

| Area | Current state and next boundary |
| --- | --- |
| Frontend | React + TypeScript + Vite. Existing feature areas: `access`, `audit`, `auth`, `backup`, `cashcount`, `disciplines`, `enrollment`, `expenses`, `faces`, `members`, `notices`, `payments`, `pricing`, `reports`, `roster`, and `users`; `memberships` is still an empty placeholder. Put feature code under `frontend/src/features/<feature>/`; use shared top-level folders only for genuinely cross-feature code. |
| Backend | Express + TypeScript. Existing modules: `access`, `audit`, `auth`, `backup`, `cashcount`, `disciplines`, `expenses`, `faces`, `members`, `memberships` (read-only routes), `notices`, `payments`, `reports`, `roster`, and `users`. New domain behavior belongs under `backend/src/modules/<feature>/`; follow the actual route/service/repository pattern without adding controller layers automatically. |
| Authentication and routing | Server-side sessions are implemented and, since 2026-12-12, kept in PostgreSQL: a server restart signs nobody out. A session ends after 12 hours without use (working rule, the requirements do not say), on logout, when the account's password changes and when the account is deactivated. Every backend route except `/auth` and `/health` now requires a session and a role allowed by `backend/src/modules/auth/permissions.ts` (401 without a session, 403 for a disallowed role). Roles: `secretary` (Secretaria), `head_secretary` (Jefa de secretaría, the administrator) and `teacher` (Docente; sees only the section "Mis disciplinas" with the current and past students of the disciplines the head secretary assigns to their account in the user form, via `GET /api/roster`, with name, member number and dates only). Old stored roles map `admin` → `head_secretary` and `member` → `secretary`. The frontend has capability-based routes and navigation (`frontend/src/layouts/sections.ts` and `frontend/src/App.tsx`). |
| Persistence and tests | PostgreSQL is required and holds every module's data, the user accounts and the login sessions included (see [`postgres-migration-plan.md`](postgres-migration-plan.md) and [`database.md`](database.md)). Frontend and backend have package test scripts; root provides build and typecheck, not a root test script. Use the exact commands in the coding guide. |
| Delivery | Keep work reviewable and agree on API contracts before wiring a new frontend flow to the backend. |

## Enrollment and payment rules agreed so far

These are current project-owner clarifications for the demo flow. The spreadsheet screenshots contain historical amounts; do not treat their `$15,000` values as current tariffs. The requirements PDFs still contain older amounts and open questions, so this handoff records newer clarifications without claiming every edge case is finalized. Revisit the relevant requirements and update their approved source when the club finalizes remaining policies.

| Concept | Current working rule |
| --- | --- |
| New member | Register by unique DNI. Charge a one-time enrollment fee of `$20,000`; adding another activity later does not charge enrollment again. **Added 2026-12-23, implemented:** registering a member and collecting their enrollment are **one act**, through `POST /api/enrollment`. The club only takes a member on when they pay the enrollment and the month on the spot, and the rest of the system leans on that: the payments module reads "this member has paid something" as "this member was enrolled", which is why the enrollment stops being offered after any payment. The alta used to make two calls, so a collection that failed left the member saved and uncollected and sent the secretary to Cobros, where the enrollment box is unchecked by default — one ordinary cobro then dropped that enrollment for good. Now a failed collection removes the member it had just created, and the secretary registers them again from scratch (the collection's idempotency key keeps a retry from charging twice). The removal only ever touches the row that same request created, untouched since and with no payment, and no route reaches it. **What this does not cover:** the process dying between the two writes. `GET /api/enrollment/uncollected` lists the active members with no live payment, so such an escape is visible instead of silent; members stored before this, or imported, can appear there too. A single transaction across both modules was weighed and rejected — the reasoning is in `odd/tasks/atomic-member-enrollment.md`. |
| Monthly social fee | `$20,000` once per member and month. It may be paid with either activity or separately; do not force it to be attached to the first activity or a fixed payment order. |
| Activity fee | `$20,000` for each discipline in the current example. A second discipline adds its activity fee, not another social fee. |
| New-member proration | **Corrected 2026-12-18, implemented:** a new member enrolling after the 15th pays the enrollment fee in full plus **half of the whole monthly fee** — the social fee AND each activity fee at `$10,000` instead of `$20,000` — because the member only gets half a month. This is "media cuota" as RN-05 and RF-10 of the model PDF state it, and as the club secretary applies it; the earlier row here said the social fee was never discounted, which was a wrong reading of RN-05. The enrollment fee is never reduced. The cutoff day and the percentage are editable parameters (`afterDay` and `feePercent` in Precios). |
| Added activity (existing member) | An existing member who adds an activity mid-month pays the full activity fee (`$20,000`). No second social fee and no proration. |
| Late surcharge | Apply per activity being paid, based on its payment date: days 1–10 `$0`; days 11–15 `+$3,000`; days 16–20 `+$5,000`; day 21 onward `+$7,000` (day 31 included; the last tier has no upper bound). Add the applicable surcharge to each late activity; do not apply just one surcharge when multiple activities are late. Surcharges never accumulate across months: only the one for the current payment date applies, also when paying an overdue month. A new member's enrollment month is never surcharged, because it had no earlier due date; the following months are surcharged like any member's. |
| Carnet | The first carnet is free. A replacement costs `$3,000`. |
| Overdue months | **Changed 2026-11-26, implemented:** each overdue month is charged at the tariff in force on the **payment date** (the "monto actualizado" of the [club agreement](club-member-agreement.md)), not the tariff of the owed month. Tariff effective dates are still used for the current month and for price rises. |
| Deregistration | **Changed 2026-11-26, implemented:** a member with **2 or more** due, unpaid months (`>= deregistrationThreshold`) is deregistered (was "more than 3"), to match the club agreement; with at least 1 and fewer than the threshold the member is a debtor. A month is due from the day after the surcharge-free tier ends (day 11 with today's tiers; the current month is payable from day 1 but counts only once due, and future months never count). The threshold is set by the head secretary in Precios (pricing configuration, default 2). Re-registering requires paying everything again as a first-time member, enrollment included. |
| Month without activity | **Added 2026-11-26, implemented:** the secretary can mark a month as "sin actividad" for a member's discipline when the member did not attend; that month then owes only the social fee, not the activity fee. Any secretary may mark it (not only the head secretary). **Changed 2026-12-23, implemented:** a month may be marked while that discipline's activity fee of that month is still **owed** — the running month and any earlier owed one alike — which replaces the earlier rule of "only during that month, never afterwards". The reason is operational: the secretary is told of the absence at the counter, when the member comes to pay, often a month later. Being owed is the whole window, so a paid, future or unenrolled month is still refused, and no separate month limit is needed. The club secretary, relayed by the project owner, stated the charge this must produce: a member who did not attend in November pays November's social fee only, and December in full. The system still never infers absence on its own, because the entrance log is not a reliable record of attendance: a missing mark means nobody said anything, not that the member was away, so the mark stays an explicit, audited act. **Corrected 2026-12-23:** the undo window is the **month**, not the fee. A marked fee is never offered, so it can never be paid, and "while its fee is unpaid" would have left the undo open forever — including for a member already shown as "Al día", for whom one click would have resurrected a debt they never saw at the counter. The mark can now be taken back only while that month still owes something, **or on the club day the mark was made**; once the member settles the month it is final, and the screen stops offering it. The same-day grace exists because a mark can settle its own month on the spot (when only that activity fee was left), which would otherwise make a mis-click unfixable outside the database. Working assumptions, not stated by the owners: the same secretary or any other can undo it inside that window, and a mark is refused when that discipline's activity fee for the month is already paid or when the member is deregistered (`odd/tasks/retroactive-activity-pause.md`, O2, leaves deregistered members open). Marks are stored in PostgreSQL (table `activity_pauses`, unique per member, discipline and month; covered by the database dump; `activity-pauses.json` is only what `pnpm import-json` reads once) and each mark and undo is audited. |
| Partial payments | Not accepted (confirmed by the club owners on 2026-10-26, overriding RF-12 of the requirements PDF). Each concept is paid in full; there is no credit. A paid/unpaid state per concept is enough. |
| Advance payment | Paying months ahead is only a club custom (allowed up to the month before a price rise), not a system rule. |
| Member account states | The working states are up to date (no debt), debtor, and deregistered. Track unpaid concepts and periods so balances remain accurate even when the member pays components in a flexible order. |

### Processing flow

1. Search by DNI. If no member exists, validate the required registration data and create one; do not create a duplicate record for an existing member.
2. Identify whether the member is new, up to date, in debt, or deregistered. For an existing member, show unpaid periods and concepts before collecting money. Reaching the deregistration threshold of due, unpaid months (2 by default) means deregistration: the debt is frozen, the old months must be paid first, and only then the member re-enrolls as a first-time member (enrollment and the current month's fees); preserve the prior history.
3. For each month, charge the social fee once and one activity fee per enrolled discipline. These are separate payable concepts: the social fee may be paid with either activity or later, and paying one concept does not settle the others.
4. Determine the payment date for each activity separately and apply that activity's surcharge tier. Keep enrollment, social fee, activity fees, surcharges, and carnet replacement as separate line items.
5. Record the payment method (cash, debit, or QR for member payments; transfer is mainly used for rentals in the current process) and issue a numbered receipt. Recalculate the member's outstanding balance and status from paid and unpaid concepts/periods. Do not physically delete a payment; an annulment requires a reason and is restricted to the Head of Secretariat by the approved requirement.

Examples for two disciplines:

- Existing member, both activities paid days 1–10: `$20,000` social + `$20,000` per activity = **`$60,000`**.
- New member, both activities paid days 1–10: the same `$60,000` + `$20,000` enrollment = **`$80,000`**.
- One activity paid on time and the other on day 13: **`$63,000`** (one `$3,000` surcharge).
- Both activities paid on day 13: **`$66,000`** (two `$3,000` surcharges).
- Both activities paid days 16–20: **`$70,000`**; both paid from day 21 onward (including day 31): **`$74,000`**.
- New member after the 15th, one discipline, paid days 1–10: `$20,000` enrollment + `$10,000` social + `$10,000` activity = **`$40,000`**.
- New member after the 15th, two disciplines: `$20,000` + `$10,000` + `$10,000` + `$10,000` = **`$50,000`**.
- Existing member adds a second discipline mid-month: **`$20,000`** for the new activity only.

The club currently accepts flexible payment arrangements and expects details to be refined as development progresses. Keep social fee, activity fees, enrollment, carnet replacement, and surcharges as distinct concepts. Do not assume that paying one component settles another.

These rules come from project-owner answers and are not yet reflected in the approved requirements PDFs, which still hold older amounts. Ask the project owners to confirm them and update the approved source.

## Next project work

Frontend routing, route protection, payments (the `/cobros` section) and the configuration section (`/configuracion`, with the pricing and member-category tabs) are implemented. Check the approved requirements before extending them. Role-based authorization is distinct from merely requiring a signed-in session.

Tariffs, late-surcharge tiers, the new-member proration (cutoff day and percentage), discounts, promotions, and price increases must not be hardcoded. Each tariff has an effective date, so past and overdue periods keep the price in force at the time.

Pricing backend: `/api/pricing` (read: secretary and head secretary; writes: head secretary only), stored in PostgreSQL (table `pricing_config`, one row; no row means the default prices; `backend/data/pricing-config.json` is only what `pnpm import-json` reads once). Tariffs of past months cannot be edited or deleted; a price rise is a new tariff with a later `effectiveFrom`. Discounts and promotions are not configurable yet.

Payments are stored append-only in PostgreSQL (table `payments`, migration 103); receipt numbers come from the shared counter inside the payment's transaction; a payment snapshots its charge lines, and an annulment is a recorded reason, actor and date on the payment, never a deletion.
Receipt numbers are correlative integers allocated in the same write as the payment, never reused (also not after an annulment). The service is wired in `server.ts` and served under `/api/payments` (secretary and head secretary; only the head secretary annuls). The signed-in user is always the actor; amounts and `registration.enrollmentDate` in a body are ignored (a first-time registration is charged on the day it is made):
- `GET /members/:memberId/account` owed concepts and standing; `GET /members/:memberId` history; `GET /receipts/:receiptNumber` one receipt.
- `POST /preview` `{ memberId, concepts, registration? }` prices without writing; `POST /` adds `method` and a client-generated `requestId` (8–100 characters, reused on every retry of the same cobro) and returns 201 with the stored payment; repeating a `requestId` for the same member and concepts returns the existing payment instead of charging again, and reusing it for a different payment gives 409; `POST /:id/annul` `{ reason }` (head secretary).
- Find a member by DNI with `GET /api/members?search=<dni>`; payments has no search of its own.

Moving the remaining JSON modules to PostgreSQL was decided by the owners on 2026-11-25; the proposed plan and the decisions to agree before starting are in [`postgres-migration-plan.md`](postgres-migration-plan.md). Do not use real club/member records or credentials for demonstrations.

## Member payment history

Added in commit `c9079ea` (`feat(members): show payment history under the member record`).

- The member record shows a read-only "Historial de pagos" section below the member sheet, only for users with `payments:read`.
- Columns: receipt number, date, detail lines, total, method, state (`Vigente` or `Anulado`) and a PDF receipt link. Newest payment first; the receipt number breaks same-day ties.
- Annulled payments stay listed with their reason (RNF-08), and an inactive member keeps its history (RF-05, RF-06).
- It reuses the payments feature: `fetchHistory` (`GET /api/payments/members/:memberId`), `ReceiptPdfLink`, `lineLabel`, `methodLabel` and `describeReadError`. A failed read shows one short line and never blocks the record.
- Code: `frontend/src/features/members/components/MemberPaymentHistory.tsx` and `frontend/src/features/members/hooks/useMemberPaymentHistory.ts`. Tests: `MemberDetailScreen.payments.test.tsx` in the same components folder.

## Project-owner answers of 2026-11-25

Answers to the requirements gap review. They are owner clarifications, not yet reflected in the approved PDFs; confirm them there when the PDFs are next revised. Nothing below is implemented unless it says so.

### Decided: to build

| Topic | Owner answer |
| --- | --- |
| RF-09 trial class | Add a "clase de prueba" charge. All of its money goes to the teacher. Design agreed 2026-11-26: |
| | **Not a member.** A trial class never creates a member record. It is its own record: DNI, first name, last name, discipline, date, amount, teacher, receipt number and the user who charged it. |
| | **Per-discipline settings.** The discipline form gets two fields, edited by the head secretary together with the teacher in charge: the trial class price (around `$10,000` today; the owner said "10") and how many trial classes a person may take in that discipline (2 today, editable per discipline). |
| | **Charging.** In Cobros, "Clase de prueba": enter the DNI, choose the discipline; the system counts that DNI's trial classes in that discipline and refuses one over the limit; the price comes from the discipline; a numbered receipt is issued. No surcharge and no social fee. |
| | **History.** A "Clases de prueba" list searchable by DNI and discipline. When the same DNI later becomes a member, the member record shows the trial classes taken. |
| | **Settlement.** Trial classes appear on their own line in the teacher settlement, 100% to the teacher. **Implemented 2026-12-01:** the settlement shows the count and total of the discipline's trial classes dated in that month, annulled ones excluded, on screen and in the spreadsheet, apart from the fees. Open point on teachers: see [Coordination](#coordination). |
| | **Out of scope.** Whether the person is fit (apto) is the teacher's decision and is not recorded. |
| | **Implemented (backend, T2).** Stored in the PostgreSQL table `trial_classes` (migration 104; the old `backend/data/trial-classes.json` is only read once by `import-json`), never with the payments. `POST /api/payments/trial-classes` charges `{ dni, firstName, lastName, disciplineId, method, requestId }` (secretary and head secretary; `201`, a repeated `requestId` with the same body returns the same record, a different body is `409`); `POST /api/payments/trial-classes/:id/annul` `{ reason }` (head secretary only); `GET /api/payments/trial-classes?dni=&disciplineId=` (newest first, DNI normalized) and `GET /api/payments/trial-classes/:id`. The record snapshots the price, the lead teacher (id and name) and the discipline name, and takes the receipt number from one series shared with member payments (the shared PostgreSQL receipt counter). Rules confirmed 2026-11-30: (1) annulment is the head secretary's, with a reason, and an annulled one no longer counts toward the limit; (2) the same four payment methods; (3) DNI as for members (7-8 digits, dots and spaces stripped); (4) one receipt series shared with payments; (5) refused when the discipline is inactive or has no trial price; (6) a member may take one in a discipline they are not in, same limit; (7) the name is typed or prefilled by the screen from the member (the backend does not look the member up); (8) the price is stored on the record; (9) the teacher stored is the discipline's lead teacher at that time; (10) trial income is counted in the revenue report and the Arqueo (see the next row). |
| | **Implemented (receipt and Cobros UI, T3 and T4).** `GET /api/payments/trial-classes/:id/receipt.pdf` (`payments:read`) downloads the numbered receipt as `comprobante-clase-de-prueba-NNNN.pdf`, with the club header, the person's name and DNI (no member number), discipline, teacher, amount, method, the secretary who charged it and the ANULADO mark with its reason. In Cobros, a "Clases de prueba" tab holds the charge form (only disciplines that are active and have a trial price; a confirmation shows the total; a retry after a network error reuses its request id) and the history filterable by DNI and discipline, newest first, with the PDF link and, for the head secretary, annulment with a reason. It opens from the "no member found" notice ("Cobrar clase de prueba a este DNI") and from a member found (name prefilled). |
| | **Implemented (revenue, Arqueo and member record, T5).** Trial classes are income: the revenue report reads them through `createTrialClassIncomeSource` (over the `TrialClassSource` port, combined with the payment source in `server.ts`) as concept `trialClass`, shown as "Clases de prueba" in the concept table, the receipts detail (the person's name, no DNI), the xlsx/PDF exports and the Arqueo expected totals, so a cash trial class no longer shows as a shortage. Income is counted on the trial class date; an annulled one is listed apart like an annulled payment. The teacher settlement now shows them on their own line (see the Settlement row); the discipline income still leaves them out. The member record shows a read-only "Clases de prueba" section with the trial classes of the member's DNI (date, discipline, teacher, amount, status, PDF link). |
| RF-26 automatic status | Add a scheduled process that marks members as debtor (moroso) when they owe, so the status does not depend on a screen reading it. **Implemented (backend):** see [Scheduled standing (RF-26)](#scheduled-standing-rf-26). |
| RF-21 due-soon notice | Add a section to send a WhatsApp message to a member whose fee is about to fall due ("próximo vencimiento"). Mass WhatsApp sending is left for the club to decide. **Implemented 2026-12-01** as a second tab of "Avisos", "Próximos a vencer" (`GET /api/notices/due-soon`, same permission as the debt notices). It lists active members whose only unpaid month is the current one, with the total of that day, the guardian for a minor, and a WhatsApp link sent by hand. The message warns about a surcharge only when that member would pay more after the due date. Decided by Joaquín: the list is offered only during the last 3 days without surcharge (8 to 10 with the default tiers); the window follows the configured tiers. Not done: mass sending and any record of who was already notified. |
| RF-16 rentals | Now in scope (overrides "Opcional" and the earlier "out of phase"). Record rental charges per tenant and month, in a section for charging tenants. **Implemented, 2026-11-30**: backend and the "Alquileres" section (screens), see [Rentals (RF-16)](#rentals-rf-16). |
| Rental transfers | In Cobros, add a form to record money received by bank transfer for rentals. **Implemented, 2026-11-30**: a rental charge accepts method `transfer` with an optional bank reference and transfer date, and Cobros has the "Alquileres" tab for it (see [Rentals (RF-16)](#rentals-rf-16)). |
| RNF-09 consent | Record consent when a member is registered, not only at face enrollment. Two forms: a virtual consent accepted in the system, and the paper consent the club already uses. Needs a database migration. Draft text: [`member-consent-draft.md`](member-consent-draft.md). The club's own paper form is [`club-member-agreement.md`](club-member-agreement.md): it holds club rules and a liability waiver but not the Ley 25.326 information, so the data clause from the draft is added to it. **Implemented 2026-12-09 (backend and screens):** migration `205_add_member_consent.sql` adds five consent columns to `members` (form `virtual` or `paper`, the text version for a virtual one, the date given, who recorded it and when). The member record carries `consent: { form, textVersion?, givenOn, recordedBy, recordedAt }` or `consent: null`. `POST /api/members` refuses a member without a valid consent (400, field `consent`): a virtual one needs `textVersion` equal to the server constant `CURRENT_CONSENT_TEXT_VERSION` (`draft-2026-12`; consents recorded with `draft-2026-11` stay as they were) and `accepted: true` and is dated the registration day; a paper one needs `givenOn`, a real date not in the future. `POST /api/members/:id/consent` (`members:write`, 201) records it later for a member without one; a second one is 409 (never overwritten; withdrawal is out of scope) and it is audited as an `update` of the field `consent`, without personal data. `GET /api/members?consent=missing` lists the members without it and `GET /api/members/summary` counts them as `withoutConsent`. **Existing members have no consent** (decided 2026-12-09): the 14 members stored before this are shown as "Sin consentimiento" until they sign; they are not assumed to have signed on paper. The seed and the importer may carry a consent; without one the member stays without. The Spanish text is `frontend/src/features/members/consent/consent-text.ts` (same version id as the server) has the club's name and address given on 2026-12-13 (Club Atlético Independiente, Av. Senador Pérez 178, San Salvador de Jujuy); only the `[correo del club]` is still pending. |
| RF-28 Excel import | Required, as a read-only historical lookup, for the club's own use. **Implemented 2026-12-12:** `pnpm --filter @club-socios/backend import-history -- <path-to-xlsx> [--dry-run]` loads the 12 monthly sheets of the club's income workbook (Sept 2025 to Aug 2026) into `history_months` and `history_receipts` (migration 206) exactly as written; running it again replaces the previous load. The "Histórico" section (`/historico`, `GET /api/history/months`, `/months/:period`, `/search?q=`, permission `reports:read`) shows one month at a time with that sheet's own columns. Daily subtotals are recomputed from the receipts; in 15 places the Excel's own subtotal is wrong and the screen shows the correct sum (decided 2026-12-11). Nothing is linked to members, payments or the receipt counter. The workbook holds personal data and is never committed, so each computer runs the import with its own copy. Feature document: `odd/tasks/historical-excel-import.md`. |
| RNF-04 storage | Migrate every module from JSON to PostgreSQL. |
| Padrón | Build a padrón of former and active students (alumnos y exalumnos), and a padrón of members with more than 6 months of activity. Both can be viewed on screen and downloaded as PDF. Fields: at least DNI, first name, last name and discipline, plus the usual data of a padrón (exact list not defined). "More than 6 months" means either 6 months active owing nothing and with nothing pending, or attending the club for more than 6 months. **Implemented 2026-12-02 as ONE padrón, one row per member** (decided with Joaquín after the club said it is used to know who may vote; the interview copy listed all members with name, surname, phone and DNI). Section "Padrón" (`/padron`, `GET /api/padron`, permission `members:read`): N.º de socio, apellido y nombre, DNI (no phone column), disciplines, member since, tenure in whole months, status and an empty "Firma" column to sign on paper; printed or saved as PDF through the browser with the club letterhead. Working rules, not confirmed by the owners: an active member is listed only when up to date through the current month (the same account standing as the RF-19 settlement) and with at least 6 months of tenure (editable minimum); a baja is shown only when the filter asks for "Inactivos o dados de baja" or "Todos", counted up to its baja date, and does not need to be up to date. Age is NOT checked yet: the club has still to say whether minors vote. Feature document: `odd/tasks/padron.md`. |
| Cash count history | Done 2026-11-30: the Arqueo "Historial de cierres" lists every close, today's included, newest first, with a "Hora" column on the club's clock. Since T7 the closes live in the PostgreSQL table `cash_counts` (migration 107, unique business date; the old `cashcounts.json` is only read once by `import-json`). |
| Member payment history | Required. Done: see [Member payment history](#member-payment-history) (`c9079ea`). |

### Decided: rules

| Topic | Owner answer |
| --- | --- |
| RF-25 roles | Keep the current roles. Tesorería is not linked to the system for now; the head secretary does most of the administration. |
| RF-12 partial payments | Not accepted; confirmed again. Do not build. |
| Late surcharges | Every surcharge goes to the club, never to the teacher. **Implemented:** the settlement keeps surcharges out of the fee amount and labels them "para el club" on screen and in the spreadsheet. |
| RF-19 "al día" | Per discipline: members who are active, have their fees paid, and owe nothing. The list comes with the amount collected, for the teachers' settlement. **Implemented 2026-11-30:** a member is listed when they paid that discipline's fee for the month and are up to date: active, and owing nothing through that month (social fee and every discipline; months without activity are not owed), as the payments stand when the report is generated. A member deregistered in or before that month, or inactive today, is not listed; debt for later months does not count. **Assumption to confirm with the club:** that "owe nothing" means the whole account through the settled month. **Decided 2026-11-30 (Joaquín), to confirm with the club:** the amount is every fee collected for the discipline and month, including from members who are not listed, and the report says so. |
| "Vence" | The fee fell due (the due date passed without payment). |
| Old debt on re-registration | Decided 2026-11-26. Deregistration does not cancel the fees already owed. The debt is frozen at deregistration: the unpaid months up to that date stay on the account, and no new monthly fees accrue while the member is deregistered. Owed months are priced at the tariff in force on the payment date; surcharges follow the existing rule (by payment date, never accumulated). To re-register, the member must **first pay the old debt**, then pay as a first-time member (enrollment included). **Implemented:** the freeze. A member who reaches deregistration gets a record in PostgreSQL (table `deregistrations`, at most one open record per member; covered by the database dump; `deregistrations.json` is only what `pnpm import-json` reads once) with the due date on which the threshold was reached and the last owed month (that date's month). The backend checks at start and then once a day while it runs, and also just before registering a payment; the date is rebuilt from the payment history, so a late check stores the real one. While the record is open the member stays deregistered, paying old months does not bring them back, and no later month is owed (account, entrance check, debt notices, members screen). Not audited: the audit log has no system actor. **Implemented (re-registration):** a deregistered member who has paid before cannot register again while any frozen month is unpaid: the backend answers 409 "Pay the previous debt first" (preview and payment) and the account reports `enrollmentAvailable: false`; Cobros shows "Está dado de baja. Primero debe pagar la deuda anterior; después puede reinscribirse." with the enrollment disabled. A member who never paid is still a first-time member and is not blocked. Once the old debt is paid, the account offers the enrollment plus the current month's fees (`reregistration`), charged exactly as a first registration (the social fee and the activity fees at half after the cutoff day, no surcharge that month). The same payment closes the record (`closedOn` = the registration date), written after the payment is stored; if closing fails the member keeps the freeze, and repeating the same request finishes it without charging twice. The months between the deregistration and the re-registration are never owed: every account reading (account, entrance check, debt notices, members screen, the daily check) starts at the month of the latest closed record, so the gap cannot deregister the member again. A later deregistration opens a new record and works the same way. A re-registration payment cannot be annulled (409), so a closed record never describes a member who did not re-register; the history is kept in full. |
| Carnet at reception | The club agreement requires showing the member carnet at reception. That check stays manual at reception; the system does not ask for the carnet. |
| RF-13 payment method | The club has a Mercado Pago Point for QR. Transfers cannot be matched automatically because they arrive in a Banco Macro account. |

### Scheduled standing (RF-26)

Decided 2026-11-30 by the project owners (user, option A with the proposed defaults); feature document `odd/tasks/scheduled-standing.md`.

| Topic | Rule |
| --- | --- |
| Store | PostgreSQL tables `member_standings`, `standing_history` and `standing_run` (migration 106; the old `backend/data/standings.json`, `STANDINGS_FILE`, is only read once by `import-json`, which keeps its history). The repository still returns `{ evaluatedAt, members, history }`: `members` holds, for every **active** member, `{ standing, since, dueMonths, lastPaymentOn }`; `history` is every change of standing, `{ memberId, from, to, on, recordedAt }`, append-only, kept with no expiry. A run takes an advisory lock, so the daily run and "Actualizar ahora" never interleave. The field is called `standing`, never `status` (the member `status` is administrative). Stored rows that fail the shape check are refused. |
| Read model | The stored standing feeds only the Morosos section and the history. Cobros, the account, the entrance check and registration keep deriving the standing live, so the stored one can be stale until the next run. The deregistration records stay their own store. |
| Run | The scheduler (at start and then once a day, next to the backup scheduler) runs two isolated steps: the deregistration check, then the standing update. A failure in one never stops the other; only fixed messages are logged. Both use one derivation (`deriveMemberAccount`, shared with the debt notices), so they never diverge. A run adds a history entry only when a member's standing changed (the first evaluation of a member has `from: null`), so repeating it the same day adds nothing. Inactive members are not stored and add no history. |
| Since | Debtor: the due date of the oldest due unpaid month (day 11 today). Deregistered: the date of the open deregistration record. Up to date: the day the run first saw the member up to date (rebuilding it from the payments is not cheap, and nothing needs it). |
| Endpoints | `GET /api/standings/debtors` (debtors and deregistered, active members only, deregistered first and then the oldest `since`): the columns come from the last run, except `totalOwed` and the WhatsApp link/recipient, which come live from the debt notices. `GET /api/standings/members/:memberId/history`, newest first. Both need `notices:read` (secretary and head secretary). `POST /api/standings/refresh` runs the same two steps now and answers `{ evaluatedAt, changed }`; it needs `standings:refresh` (head secretary only). The refresh is not audited: like the daily run it only rewrites derived state and decides nothing. |
| Notifications | Becoming a debtor sends nothing automatically; mass WhatsApp stays the club's decision. Deregistration does not set the member inactive. |
| Screen | Section "Morosos": N.º de socio, Socio, Estado, Moroso desde, Meses vencidos, Total adeudado, Último pago, WhatsApp; "Actualizado el ..." and, for the head secretary, "Actualizar ahora"; a member's history opens from the row. |

### Rentals (RF-16)

Decided 2026-11-30 by the project owners (user, all ten proposed rules); feature document `odd/tasks/rentals.md`. Backend and screens done (2026-11-30).

| Topic | Rule |
| --- | --- |
| Store | PostgreSQL tables `rental_spaces`, `rental_tenants`, `rental_agreements` and `rental_charges` (migration 105; the old `backend/data/rentals.json` is only read once by `import-json`). The one-active-agreement, unique-space-name and one-charge-per-month rules are database constraints. |
| Endpoints | All under `/api/rentals`, behind `payments:read`. Catalogs: `GET`, `POST` (201), `PUT /:id`, `POST /:id/deactivate` and `/:id/reactivate` on `/spaces`, `/tenants` and `/agreements`; the writes need the new capability `rentals:manage` (head secretary only). Charges: `GET /charges?tenantId=&spaceId=&period=` (newest first), `GET /charges/:id`, `GET /charges/:id/receipt.pdf`, `POST /charges` (`payments:collect`, 201; a repeated `requestId` with the same body returns the same record, another body is 409) and `POST /charges/:id/annul` `{ reason }` (`payments:annul`, head secretary). |
| Charge body | `{ tenantId, spaceId, period: 'YYYY-MM', amount?, method, transferReference?, transferDate?, requestId }`. `period` is the rented month, from 12 months back to 3 ahead of the club month. `amount` defaults to the active agreement's monthly amount and can be corrected; without an agreement it is required. `transferReference` (at most 100 characters) and `transferDate` (a real date, not in the future) are only allowed with method `transfer`. The tenant and the space must be active. |

The ten rules:

1. Spaces are an editable list (name unique ignoring case and accents, active), managed by the head secretary.
2. Tenants: name required; contact and CUIT/DNI optional (stored as digits); not members; managed by the head secretary.
3. Agreements: tenant + space + monthly amount, one active agreement per tenant and space; the charge takes the amount from it and it can be corrected.
4. No rent debt: only the charge is recorded and nothing is owed.
5. One receipt per tenant, space and month (a second non-annulled charge is 409); two months are two receipts.
6. The same four payment methods as member payments.
7. The receipt number comes from the receipt counter shared with member payments and trial classes (PostgreSQL, taken inside the charge's transaction); PDF "Comprobante de alquiler".
8. Annulment by the head secretary only, with a reason; never deleted, and an annulled charge frees the month.
9. Cobros gets an "Alquileres" tab for transfers: method fixed to transfer, optional bank reference and transfer date. No automatic matching.
10. Rentals appear in the revenue report and the Arqueo as concept `rental` ("Alquileres"), on the day they were charged; a transfer does not change the expected cash, cash does; they never enter the teacher settlement.

Screens (`frontend/src/features/rentals`, charge form reused by Cobros):

| Where | What |
| --- | --- |
| Section "Alquileres" (`/alquileres`, `payments:read`, right after Cobros) | Tabs "Cobrar", "Historial", "Inquilinos", "Espacios" and "Convenios". "Cobrar" (only with `payments:collect`): Inquilino and Espacio (active ones), Mes (12 months back to 3 ahead, the current one by default), Importe (prefilled from the active agreement and editable; required without one), Medio de pago; with Transferencia, an optional "Referencia bancaria" and "Fecha de la transferencia" (not in the future); a confirmation with the total, then the receipt number and its PDF. The request id survives a network retry, so a retry never charges twice. |
| Historial | Filters by inquilino, espacio and mes; N.º recibo, Fecha, Inquilino, Espacio, Mes, Importe, Medio (with the bank reference and transfer date), Estado (Vigente or Anulado), PDF; "Anular" with a reason only with `payments:annul` (head secretary). |
| Inquilinos, Espacios, Convenios | Lists with "Inactivo" badges, read-only for everyone with `payments:read`; "Nuevo ...", "Editar", "Dar de baja" and "Reactivar" only with `rentals:manage` (head secretary). An agreement is created for an active tenant and space and only its monthly amount can be edited. |
| Cobros, tab "Alquileres" | The same charge form with the method fixed to Transferencia and the reference and date fields always visible, plus a "Ver alquileres" link to `/alquileres`. Without `payments:collect` it shows a notice and the link only. |

For Joaquín (reports): the revenue report gained the concept `rental` in `INCOME_CONCEPTS`, with the tenant's name as `payer` (no `memberId`, no `disciplineId`); the report screen labels it "Alquileres" and names the payer "(alquiler)". The teacher settlement and the discipline income ignore it.

### Backup (RNF-03)

| Parameter | Owner answer |
| --- | --- |
| Destination | The same disk for now. Suggest to the club board (comisión) buying an inexpensive disk used only for backups. |
| Retention | Keep the current rule: the newest copy of each of the last 30 days that have copies, plus always the 5 most recent. |
| Who copies and restores | Only the head secretary, when she decides. The automatic daily copy stays. |
| Encryption | Not for now. |
| Schedule | The copy runs only while the backend runs on the secretary's PC; if the PC is off, no copy is made that day. |

### Still open

- Padrón: minors may vote when they meet the padrón's conditions (club answer, 2026-12-13), so age is not checked. Still open: whether the phone column is wanted (it is not shown), and whether bajas and members who owe fees should ever be listed for the vote.
- Mass WhatsApp sending: for the club to decide.
- Reported issue to reproduce: creating a teacher account for a discipline such as basketball shows it already linked to that discipline. By design, a teacher's disciplines are the ones ticked under "Disciplinas que dicta" in the user form, or the teachers chosen in the discipline form; the empty user form preselects none. Reproduce before treating it as a bug.

## Work split (agreed 2026-11-26)

Each person owns different modules, so the two branches do not edit the same files. The rules for every item are in [Project-owner answers of 2026-11-25](#project-owner-answers-of-2026-11-25).

### Manu (branch `manu`): money and charging, mainly `payments`

1. Debt rules: owed fees at the tariff in force on the payment date; deregistration after 2 unpaid months as an editable parameter; old debt paid before re-registering.
2. "Mes sin actividad": manual mark by any secretary, only during the month.
3. RF-26: scheduled process that stores the debtor status.
4. RF-09 trial class: the two discipline-form fields, the charge in Cobros, and the history.
5. RF-16 rentals: charges per tenant and month, plus the transfer form in Cobros. Done 2026-11-30 (backend and screens).
6. Cash count: the history shows the latest close and its time. Done 2026-11-30.

### Joaquín (branch `JoakoG`): members, reports and notices

1. Padrón: done 2026-12-02 (one list of members, see the Padrón row); minors are listed like any member (club answer, 2026-12-13).
2. RNF-09 consent at member registration (virtual and paper), with its database migration. Done 2026-12-09, by Manu with Joaquín's agreement (see the RNF-09 row).
3. RF-21: section to send the due-soon WhatsApp notice (done, see the RF-21 row).
4. Teacher settlement: surcharges stay with the club and the RF-19 "al día" definition is applied (done, see the RF-19 row); the trial class line (100% to the teacher) is done too (see the RF-09 Settlement row).
5. RF-28: historical Excel import, read-only lookup (done by Manu, 2026-12-12; see the RF-28 row).
6. Reproduce the reported issue of a new teacher already linked to a discipline.

### Coordination

- Trial class to settlement: **done 2026-12-01.** The settlement reads trial classes through the report income source (`createTrialClassIncomeSource`), so it needed no new port.
- **For Manu, open point (trial classes and teacher changes):** the settlement shows **one line per discipline**. Each trial class stores the lead teacher at the time of the charge (`teacherId`, `teacherName`), so if the lead teacher changes during a month, the line adds both teachers' money together and does not say how much belongs to each. Until that is changed, the "Clases de prueba" history in Cobros shows the teacher of each class. Joaquín chose the single line for now (2026-12-01). The alternative is a breakdown by teacher, which needs the teacher to reach the report (`IncomeEntry` does not carry it). Revisit if a discipline can have trial classes of more than one teacher in the same month.
- Due-soon notice: it reads the debt status that Manu's item 1 changes; land that first or agree the fields it reads.
- PostgreSQL migration: not in parallel with feature work. Each person migrates the modules they own after finishing their features, following the pattern already used for face profiles and the entrance log ([`database.md`](database.md)).

## Engram portability and safety

`.engram/config.json` names this project `club-socios`. The shareable source is this reviewed handoff, not a native Engram export. Each contributor can manually save this file into their own local Engram database by following [the PowerShell instructions](../.engram/README.md); cloning does not synchronize local Engram memories. Do not import parent-project history or commit native exports containing local account or filesystem metadata. Importing this handoff changes a contributor's local Engram database, not the Git repository.

## After pulling the role change

A local `backend/data/users.json` created before the role change stores `demo@club.test` as `member`, which now maps to `secretary` and cannot open Usuarios. This only matters before the first start with PostgreSQL accounts (migration 108), which imports that file once; afterwards the accounts live in the `users` table and the file is no longer read. Delete that local file (it is gitignored demo data) before that first start so the backend creates the accounts from `backend/src/database/demo-users.json`, where `demo@club.test` is `head_secretary` and `secretary@club.test` and `teacher@club.test` exist with the same demo password.

## Shared JSON store

`backend/src/database/json-store.ts` provides `createJsonStore<T>(filePath, defaultValue)`, returning `read()` and `update(fn)`. A missing file yields the default value, writes are atomic (temp file + rename) and serialized per file, and invalid JSON on disk throws instead of being overwritten.

- Each module owns its own file (for example `members.json`); do not share one file between modules.
- It is demo-only: not for production, real data, or multi-process use.
- Domain code depends on a repository interface; only the JSON repository implementation may import this helper.
- Run its tests with `pnpm --filter @club-socios/backend test`.
