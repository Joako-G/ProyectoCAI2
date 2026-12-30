# Scholarships (becas)

## Objective
A member with a scholarship is charged, and owes, only what the scholarship does not cover. The kinds of scholarship are set by the club without a developer. Branch `manu`. Runner: Vitest per package. TDD: on (project practice).

## Problem
The system had no notion of a scholar: a member who pays nothing accumulated debt every month, was turned away at the entrance and ended up deregistered.

## Specs
All answers are the project owner's (2026-12-30).

- S1 — They exist: *"tenemos al menos 4 al año"*.
- S2 — Total: *"las becas son totales no pagan nada"*, *"si es total cubre todo"*. Social fee, activity fees, enrollment and card replacement.
- S3 — Partial: *"lo unico que no paga es la cuota de la actividad"*, *"si es pacial solo la parte de la actividad del docente"*.
- S4 — Coverage is configurable, by percentage or by fixed amount: *"montod fijos. eso podemosde modificarlo para que sea configurable"*.
- S5 — Who grants it: secretary, club and teacher decide together from a note the applicant presents; *"ya la secretaria deberia de anotarlo en el sistema"*. The system records the result, not the decision process.
- S6 — Expiry is not known yet: *"puede ser mensual ponele connfiguracion para poder determinarlo anual o algo asi"*. A kind proposes a number of months or no expiry, and each grant may change it.
- S7 — Late surcharge on what a partial scholar still pays is not known yet: *"hacelo los 2 con una opcion"*. A switch on each kind.

## Requirements
The approved model PDF does not mention scholarships. The research PDF records contradictory accounts ("Sin confirmar"). The owner's answers above settle it; **the PDF still has to be updated by the owners**. RNF-13 is why everything above is a parameter; RNF-08 is why nothing granted is ever deleted.

## Decided while building
- A grant copies its kind's name, coverage and surcharge. Changing a kind affects later grants only: debt is derived every time, so a live link would rewrite past months.
- One scholarship per member and month. Renewing is granting again after the last month.
- A grant may start in a past month, because the existing scholars already show debt. Unpaid months stop being owed; paid ones are never refunded.
- A mistaken grant is annulled (it stops counting for every month) and an ending one gets an earlier last month. Neither is deleted.
- A deregistered member whose scholarship covers the debt that deregistered them goes back to active: they would not have been deregistered.
- A new scholar still gets a receipt, for $0 when all is covered, because "has a payment" is what the system reads as "was enrolled".
- Classes at the end of the month and a scholarship are not combined.
- The starting kinds, `Beca total` and `Media beca`, last 12 months. The surcharge switch changes nothing while the activity fee is covered in full, because the surcharge is charged per activity.
- The teacher's settlement does not list a student whose activity fee was $0: it lists who paid.

## Tasks
- [x] T1 — Kinds of scholarship: migration 215, repository, service, routes, permissions, audit.
- [x] T2 — Granting, ending and annulling, with the deregistration review.
- [x] T3 — Debt, charge, enrollment, receipts and settlement.
- [x] T4 — Screens: Configuración, member detail, Cobros, Alta de socio.
- [x] T5 — Full suites, browser check, hand-off document.

Route: inline (owner's session rule: no agents unless asked).

## Verification
- Backend: 3066 tests in 194 files pass, `tests/database` run on its own; both typechecks clean.
- Browser, on a throwaway database (2026-12-30): total and half scholarship, partial by percentage and by fixed amount with and without surcharge, a second scholarship refused, annulling, ending, a past first month, a deregistered member who comes back and one who does not, a new scholar at $0, and a failed enrollment that leaves neither member nor scholarship. Desktop and 375 px.
- Frontend: typecheck clean and the full suite passes.

## Next step
The owners confirm the starting values (12 months, surcharge on) and update the model PDF.
