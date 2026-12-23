# Retroactive month without activity

## Objective
Let a secretary mark a **past** owed month as "sin actividad" at the counter, so that month owes the social fee only. Branch `JoakoG`. Delivery: work-unit commits. Runner: Vitest per package (`corepack pnpm --filter @club-socios/backend test`, `corepack pnpm --filter @club-socios/frontend test`).

## Problem
`markActivityPause` hardcodes `period = today().slice(0, 7)` (`backend/src/modules/payments/payment.service.ts`), and `markableDisciplineIds` offers only the current month (`frontend/src/features/payments/components/ActivityPauses.tsx`). A member who did not attend in November is still charged November's activity fee when he pays in December, because nobody could mark it in time. The secretary only learns of the absence at the counter.

## Specs

**S1 — The button marks a past owed month.** The user: *"la idea que tenia es agregar el boton sin actividad este mes para que la secretaria decida y presione segun corresponda porque si el socio no asistio en todo el mes de noviembre no corresponde pagar la cuota por actividad"*. The mark stays an explicit act of a person; the system never infers absence from the entrance log or from a missing mark.

**S2 — Resulting charge.** The user, relaying the club secretary: *"cualquier secretaria puede cobrar y si el socio no asistio el mes de noviembre por ejemplo no le corresponde pagar la cuota por actividad solo la social y el mes de diciembre completo si asiste al club"*. So: November = social fee only; December = social fee + activity fee.

**S3 — Who.** Any secretary, not only the head secretary. Same capability as today (`payments:collect`); no permission change.

**S4 — Window.** A month can be marked while that discipline's activity fee of that month is still **owed**: unpaid, with an active membership in it, at or after the member's first owed month. Being owed is the whole window — no separate month limit. This keeps every existing refusal: already paid, no membership that month, already marked, future month.

**S5 — Scope: debtors only.** The user: *"esto es solo para los deudores por el momento, para los socios que se les dio de baja nose si corresponde pagar solo cuota social o cuota completa + re inscripcion"*. A deregistered member stays refused, as today (`'A deregistered member cannot be marked without activity'`). Out of scope.

**S6 — Undo.** The mark can be undone while **that month still owes something, or on the club day the mark was made** (*"Agregá la gracia"*, 2026-12-23, answering the edge where a mark settles its own month on the spot and a mis-click would be unfixable). This replaces the current rule that only the running month's mark can be undone. It also replaces this spec's own first wording, "while the fee is still unpaid", which was vacuous: a marked fee is never offered, so it can never be paid, and the undo would have stayed open forever. The user: *"una vez que el socio deudor pague debe desaparecer el boton para evitar riesgos"*. Enforced in the service, not only hidden in the screen.

**S7 — Approved source updated.** This overrides the decision of 2026-11-26 recorded in `docs/team-handoff.md` (row "Month without activity"): *"only during that month, never afterwards"*. The row must say what now holds and who decided it, so the next reader is not misled.

## Open, not in this feature
**O1 — Two months of absence.** `docs/club-member-agreement.md` quotes the signed agreement: *"a partir de los dos meses de inasistencia deberá abonar reinscripción y cuota del mes que se incorpora"*. Nothing in the backend counts consecutive months without activity, and the owners settled on 2026-11-26 that *"Absence alone does not deregister"*. These two conflict. Retroactive marking makes it reachable: a secretary can now mark November and December in one sitting. **Decision needed from the club owners.** Do not implement either side here.

**O2 — Deregistered members.** Whether a deregistered member who did not attend pays the social fee only, or the full fee plus re-enrollment. Today the system charges the whole frozen debt (social and activity of every owed month) and then enrollment plus the month of return. Owners' call.

## Tasks
- [x] T1 — Backend: `period` is now an optional last parameter of `markActivityPause` and `undoActivityPause`, validated as `YYYY-MM` and required to still be owed (S1, S4, S6); absent, it means the running month, so every existing caller keeps its contract. `account()` exposes marks of every period. `parseActivityPauseBody` carries `period`; the undo route reads it from the query string. Route: inline. RED: 6 of 23 failing in `activity-pause.service.test.ts` (the period was ignored). GREEN: 23/23, then 1611 backend tests passing across payments, notices, standings, reports, members, access, audit and authorization. Docs updated (S7).
- [x] T4 — Same-day grace (S6): the account answers `markedOn` per mark (the club day it was made), `undoActivityPause` accepts a settled month on that day, and `undoableMarks` mirrors it. Route: inline. RED: 3 of 27 failing. GREEN: 433 payments tests.
- [x] T3 — Close the undo window (S6): `undoActivityPause` refuses once nothing of that month is owed, and the screen drops a mark whose month is settled (`undoableMarks`), so the member who has paid offers neither a button nor a reachable endpoint. Route: inline. RED: 1 of 25 failing (the undo resolved after the month was paid). GREEN: 431 payments tests, then 1614 backend and 1425 frontend. Also fixed the Spanish copy drift found doing it, and the docs (S7).
- [x] T2 — Frontend: `markableDisciplineIds` became `markableFees`, which returns every owed activity fee with its month; the section offers one button per fee, naming the month ("Sin actividad este mes" for the running one, "Sin actividad en 09/2026" otherwise) and passing it to the API. Route: inline. GREEN: 1423/1423 frontend tests, typecheck clean.

## Log
**L1 — Original request (2026-12-23).** *"ese es el problema, si la secretaria no marca la actividad del periodo anterior para cobra es porque el socio no asistio al club y no le corresponde pagar la cuota de la actividad. Seria bueno tener un boton para marcar que no se le cobra al socio la cuota por diciplina porque no asistio"*

**L2 — Correction (2026-12-23).** The premise *"si la secretaria no marca ... es porque el socio no asistio"* was not taken: a missing mark means nobody said anything, not that the member was absent. Treating it as absence would waive an activity fee on every forgotten mark, with nothing to audit. The user then restated the design as an explicit button the secretary presses (S1), which resolves it.

**L3 — Scope (2026-12-23).** Debtors only; deregistered members stay refused (S5, O2).

**L4 — Evidence (2026-12-23).** Verified against the compiled engine on the dev database: with a `2026-11` pause for `disc-voley`, November leaves only `socialFee` in `owed` and the account goes `up_to_date`. The derivation side already works; only the marking window is missing.

**L5 — Regression caught by an existing test (2026-12-23).** The first implementation put the new "that month has no activity fee to waive" check before the already-marked one. A marked fee is no longer owed, so marking twice answered the wrong case and `'refuses a mark that already exists'` failed. The marks are now read from the same `debtScope` and asked first.

**L9 — Same-day grace, asked for by the user (2026-12-23).** Closing the window in L7 left an edge: when a month's social fee was already paid and only the activity fee was left, marking it settled the month in the same click, so the undo vanished at once and a mis-click was only fixable in the database. Asked, and the user answered *"Agregá la gracia"*. The undo now also accepts the club day the mark was made, which the account reports per mark as `markedOn`. Both tiers carry the rule; the screen only mirrors it.

**L7 — Defect found by the user, fixed (2026-12-23).** *"pero una vez que el socio deudor pague debe desaparecer el boton para evitar riesgos"*, with a screen showing a member "Al día" still offering "Deshacer" on a 11/2026 mark. S6's first wording, "while the fee is still unpaid", could never refuse anything, because a marked fee is never offered and so is never paid. The window is now the month: `undoActivityPause` refuses once that month owes nothing, and `undoableMarks` keeps settled marks off the screen. The server guard is the real one; hiding the button alone would have been theatre.

**L8 — Spanish copy drift, caught while fixing L7 (2026-12-23).** T1 reworded the service's refusals from "this month" to "that month", which silently broke the regexes in `describePaymentError`: the already-paid refusal fell through to the generic copy. `PaymentsView.test.tsx` did not catch it because its mock supplies the English string by hand. `payment-format.test.ts`, which does pin the mapping, has been corrected and now carries a comment saying the English must be copied from the service.

**L6 — Tests that pinned the old rule, rewritten (2026-12-23).** Backend `month rollover` asserted that last month's mark was invisible and could not be undone; it now asserts the mark stays visible and that undoing without a period still means the running month. Frontend `'offers the action only for the activity fees of the current month'` and `'is hidden when the current month has no activity fee to mark'` asserted the current-month limit; both were rewritten, and two tests were added for marking and undoing a past month. The section's accessible name changed from "Sin actividad este mes" to "Sin actividad", since it is no longer about this month alone.
