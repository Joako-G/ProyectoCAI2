# Media cuota proration

## Objective
A new member who enrolls after the cutoff day pays half of the WHOLE monthly fee — social fee and each activity fee — not only half of the activity fee. The enrollment fee is never reduced.

## Problem
`prorateActivityFee` (`backend/src/modules/payments/pricing.ts`) reduces only the activity fee, and `charge.ts` always prices the social fee at the full tariff. With the default tariff a new member joining on the 16th is charged `20,000 + 20,000 + 10,000 = 50,000`, but the club charges `20,000 + 10,000 + 10,000 = 40,000`.

## Specs
- S1 — The owner's instruction, verbatim (2026-12-18): "si, la idea es que pague la mitad de la cuota porque va a medio mes, el monto de la inscripcion no se toca, solo la cuota social y la plata para la actividad".
- S2 — A new member (or a re-registering one) whose enrollment day is after `afterDay` pays `feePercent` of the social fee of the enrollment month AND `feePercent` of each activity fee of that month. The enrollment fee and the carnet replacement are never prorated.
- S3 — With the default tariff and rule (`afterDay` 15, `feePercent` 50), enrolling on the 16th with one discipline totals `40,000`: `20,000` enrollment + `10,000` social fee + `10,000` activity fee. With two disciplines, `50,000`.
- S4 — Enrolling on the cutoff day itself (the 15th) still pays everything in full: `60,000` with one discipline.
- S5 — Only the enrollment month is prorated. An owed earlier month, a later month and an advance month are charged in full, and an existing member adding an activity mid-month pays the full fee.
- S6 — The percentage parameter governs both fees, so it is named `feePercent` (was `activityPercent`) in the domain, the API body of `PUT /api/pricing/proration-rule`, the stored `pricing_config.proration_rule` JSON and the frontend. A migration renames the key in the deployed database.
- S7 — A prorated social fee line is flagged like a prorated activity line, so the receipt, the Cobros screen and the WhatsApp message read "(prorrateada)".
- S8 — The Precios screen no longer says the social fee is never discounted; it states the percentage applies to the social fee and to each activity fee.

## Requirements
- RN-02 / RN-05 of `docs/Modelo_Sistema_ClubOCEA.drawio.pdf` (DA-2 note, page 3): "inscripción $20.000 (pago único). Si se inscribe después del día 15 paga media cuota". In the AS-IS process the "cuota" was one monthly amount (RN-04: $40.000 for days 1–10); the split into cuota social and cuota por actividad exists only in the TO-BE, so "media cuota" is half of the whole monthly fee.
- RF-10: the system calculates the amount from the tariffs in force, the surcharge tiers (RN-04) and "la media cuota por inscripción después del día 15 (RN-05)".
- RNF-13: the cutoff day and the percentage stay editable parameters, not code.

## Scope
- In: the proration of the social fee, the parameter rename with its migration, the prorated flag and labels, the Precios copy, `docs/team-handoff.md` row "New-member proration".
- Out: the cutoff day itself (unchanged), the surcharge tiers, the enrollment fee, the carnet, and any change to how an existing member is charged.

## Constraints
- TDD: ON. Runner: Vitest per package — `corepack pnpm --filter @club-socios/backend test`, `corepack pnpm --filter @club-socios/frontend test`.
- Delivery: work-unit commits on `JoakoG`. Push and PR are the user's decision.
- The rename touches a persisted JSON shape, so migration `208_rename_proration_fee_percent.sql` must run before the server reads the row.

## Tasks
- [x] T1 — Rename `activityPercent` to `feePercent` across the domain, validation, service, seed JSON, frontend types/validation/UI and the audit label, plus migration `208_rename_proration_fee_percent.sql` for the deployed row.
- [x] T2 — Prorate the enrollment month's social fee with the same rule, flag the line so every receipt says "(prorrateada)", and reword the Precios copy, `docs/team-handoff.md` and `odd/tasks/payments.md`.
- Route: inline for both; they share `pricing.ts` and most test files, so they land in one work-unit commit, the one that adds this document. Risk: item 1 (persisted format change, migration 208).

## Decided
- 2026-12-18 (user, after checking with the club secretary): the club charges half of the social fee as well. The handoff row that said "the social fee is never discounted" was a wrong reading of RN-05 and is corrected.

## Acceptance
- A new member enrolling on the 16th with one discipline is charged 40,000 in the preview, in the registered payment and in the receipt.
- Enrolling on the 15th still costs 60,000.
- The Precios screen saves and shows the percentage for both fees.

## Log
- L1 — User request (2026-12-18): "puedes verificar como se cobra la cuota a un socio nuevo en caso de que se inscriba despues del 15, ayer probe en el club y la secretaria me dijo que paga la mitad, o sea en vez de pagar 60 para 40, son 20 de la inscripcion, 10 de cuota social y 10 para la diciplina".
- L2 — User decision (2026-12-18): "si, la idea es que pague la mitad de la cuota porque va a medio mes, el monto de la inscripcion no se toca, solo la cuota social y la plata para la actividad".
- L3 — Verified before implementing: `pricing.ts` prorated only the activity fee, pinned by `backend/tests/payments/charge.test.ts`; the source of that rule was `docs/team-handoff.md` line 32, which contradicts RN-05 of the requirements PDF.
- L4 — Verification (2026-12-18): backend `169 files / 2666 tests` and `5 files / 24 tests` pass, frontend `125 files / 1377 tests` pass, both packages typecheck. Migration 208 was run against the local test PostgreSQL on a row holding `{"afterDay": 15, "activityPercent": 50}`: it produced `{"afterDay": 15, "feePercent": 50}`, and a second run left it unchanged.
