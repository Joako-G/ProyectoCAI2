# Debt of a deactivated member

## Objective
A member a secretary deactivated comes back paying only the enrollment and the month, and the old debt stays as history. Branch `JoakoG`. Runner: Vitest per package.

## Problem
Coming back after a long time required paying the whole old debt first (rule of 2026-11-26). The club does not collect it. The research PDF (CU-08) agrees: after more than 3 months, the re-registration plus the month's fee.

## Specs
All answers are the project owner's (2026-12-30), relaying the club secretary.

- S1 — Who: a member deactivated with the "Dar de baja" button pays the enrollment, the social fee and each discipline's fee.
- S2 — When: from the moment the secretary deactivates them nothing is owed, *"ya no se le debe cobrar nada porque dejo de venir por un tiempo"*.
- S3 — *"la deuda debe quedar como historial"*.
- S4 — "La baja fue un error" undoes a deactivation, debt included (proposed, accepted by the owner).
- S5 — The system deactivates by itself the members who reach the limit of unpaid months, and that also ends their debt: *"Sí, la perdona"*. This is RF-26 ("inactivo a los 3 meses sin pago"); the number of months is the setting in Precios.
- S6 — The "Dar de baja" button stays for the secretary.

## Decided while building
- The debt is written on the member's `deregistrations` record (`waiver`), because an open record already means "must register again", and registering already closes it. No second mechanism.
- Amounts are those of the deactivation day and never change afterwards.
- If the unpaid months had already deregistered the member, the debt written down is the frozen one.
- If writing the debt fails on deactivating, the deactivation stands and the debt is written on reactivating, which fails if it cannot.
- Coming back in a month already paid charges the enrollment alone.
- A member with waived months is not "al día" in the settlement of those months (RF-19): they were never paid.
- A scholarship granted later does not take a deactivation back.
- The daily check deactivates last, after storing the standings, so the history keeps the change that led to it.
- It never touches a member who came back and has not paid yet, nor one a secretary put back with "La baja fue un error": otherwise the next check would undo the secretary's decision.
- A payment made between reaching the limit and the daily check still goes to the frozen debt, as before.

## Tasks
- [x] T1 — Migration 216, repository, service, account, reports.
- [x] T2 — Member lifecycle: before and after reactivating, and the mistake flag, audited.
- [x] T3 — Screens: both dialogs, "Historial de bajas", Cobros.
- [x] T4 — Automatic deactivation in the daily check.
- [x] T5 — Full suites and an end-to-end walk on a throwaway database.

## Next step
The owners update the model PDF (RF-05, RF-06 and the use-case diagram).
