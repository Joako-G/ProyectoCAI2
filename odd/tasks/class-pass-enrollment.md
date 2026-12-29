# Enrolling by class at the end of the month

## Objective
A person who joins in the last days of the month pays the enrollment and the classes they will actually attend, instead of the "media cuota". The secretary ticks the option in step 3 (Cobro) of `Alta de socio`. From the following month the member owes the full month like anyone else. Branch `JoakoG`. Runner: Vitest per package.

## Problem
Whoever enrolls after the cutoff day pays half of the monthly fee (RN-05). That is fair on the 16th and unfair on the 29th: a new member enrolling on 2026-12-29 is charged `30,000 + 12,500 + 12,500` for two days of December.

## Specs
All answers are the project owner's, relaying the club secretary (2026-12-29).

- S1 — What is charged. *"solo deberia cobrar la inscripcion y la clase, la cuota social y diciplina le corresponderia pagar cuando comienza el mes"*. Enrollment in full, plus the classes. No social fee and no activity fee for that month, and neither is owed later.
- S2 — One price for every discipline, set in the tariffs: *"Precio unico y configurable como el valor de la cuota social o la actividad"*.
- S3 — It is one more option beside the media cuota, chosen by the secretary: *"es otro concepto a parte de la media cuota, esto debria figurar a la secretaria como otra opcion de inscripcion"*. Never automatic.
- S4 — Window. *"solo se le debe habilitar a la secretaria 5 dias antes de que finalice el mes"*, *"La opcion debe figurar hasta que acabe el mes"*, *"Un parametro configurable"*. Read as the last N days of the month with the last day included: with 5, December offers it from the 27th to the 31st.
- S5 — Classes are counted per discipline: *"deberia cobrar la clase por cada diciplina, en tu ejemplo deberia tener 2 opciones"*. Every chosen discipline has at least one class, and the counter starts at 1: *"deben comenzar en 1 para salvar el error de poner 0"*. This keeps the rule that a new member is born up to date.
- S6 — The money is split: *"va 50% para el club y 50% para la diciplina y se debe mostrar tambien en el reporte y en liquidacion por diciplina"*.
- S7 — No late surcharge: *"No aplica recargo"*.
- S8 — New members only: *"por ahora solo para los nuevos socios"*. A re-registration is refused.
- S9 — The teacher sees the member: *"El docente tiene que ver a esta persona porque paga la inscripcion y ya es socio, al cambio la clase de prueba no paga inscripcion y no es socio"*. The settlement lists them among the students, with the number of classes.
- S10 — Classes are not discounted against the entrance log. The window bounds what can be abused to a few days.

## Requirements
**Conflict with the approved PDF, resolved by the owner on 2026-12-29 and still to be written into it:**
- RN-05 / RF-10 charge a media cuota to anyone enrolling after the 15th, with no exception for the last days.
- RF-09 lists the concepts of a charge and does not include this one. Its "clase de prueba" (CU-15) is a class *before* enrolling, for someone who is not a member.

RNF-13 is why the price, the window and the percentage are parameters. RF-19 is the settlement.

## Decided while building
- `classPrice` is optional in a tariff. Absent means the club has set no price, and the option is not offered (as `trialClassPrice` works for a discipline). No default was invented, so **the option stays hidden until someone loads the price in Precios**.
- The window and the percentage live in `pricing_config.class_pass_rule` (migration 213), 5 days and 50% to start with.
- The discipline's share is stored on the receipt line (`disciplineAmount`), so a later change of the percentage never alters a past settlement.
- `registration.byClass` records on the payment that the enrollment was charged by class; that is what settles the month's social fee, which belongs to the month and not to any one discipline.
- At most 31 classes per discipline: a guard against a typing mistake, not a club rule.

## Out of scope
- Mixing the month for one discipline and classes for another in the same enrollment.
- Buying more classes later in the same month.
- Collecting by class again after annulling the enrollment payment: from Cobros the month is charged as usual.

## Tasks
- [x] T1 — Parameters: `classPrice`, `classPassRule`, migration 213, API and Precios screen.
- [x] T2 — The `classPass` concept and its price.
- [x] T3 — The month paid by class is settled.
- [x] T4 — The option in the enrollment's payment step.
- [x] T5 — Receipt, reports and settlement.
- [x] T6 — `docs/team-handoff.md`.

## Open points
- Only the head secretary can edit Precios today, so only that role can change the price, the days and the percentage. The owner said "las secretarias".
- The owners must update RN-05, RF-10 and RF-09 in the PDF.

## Log
- 2026-12-29 — T1 to T6 done. Walked through in an isolated copy (temporary database, dropped afterwards) on the real date: enrollment plus 2 classes of Básquet and 1 of Gimnasia charged 50,000 instead of 57,500; the member came out up to date and owing nothing, January was offered in full, the Básquet settlement showed 10,000 for the discipline and 10,000 for the club, and the receipt and the WhatsApp text named the classes.
