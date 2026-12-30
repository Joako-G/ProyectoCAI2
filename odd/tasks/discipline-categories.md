# Categories of each discipline

## Objective
Creating a category marks the discipline it belongs to, and choosing a discipline in step 2 of the enrollment shows by itself the category for the birth date of step 1. Branch `JoakoG`. Runner: Vitest per package.

## Problem
A member had one category for the whole club, chosen by hand in step 1. Each discipline manages its own categories, and their ages differ. This replaces S6, S7, S8 and the "categories per discipline" exclusion of [`configuracion-categorias.md`](configuracion-categorias.md).

## Specs
All answers are the project owner's (2026-12-30).

- S1 — The request: *"cuando se seleccione la disciplina debe aparecer automáticamente la categoría a la que corresponde según la fecha de nacimiento ingresada en el paso 1"* and *"cuando se cree una categoría quiero tener un check para marcar a qué disciplina pertenece"*.
- S2 — One category per discipline: *"Si un socio hace 2 disciplinas debería figurarle 2 categorías distintas"*.
- S3 — A category belongs to exactly one discipline: *"cada disciplina maneja sus propias categorías y a veces no son iguales entre disciplinas"*. The same name may exist in two disciplines.
- S4 — The categories already loaded stay without a discipline and are not offered: *"luego las elimino porque son de prueba"*.
- S5 — No repeated ages within a discipline: 4–6 and 6–9 clash; 4–5 and 6–9 do not.
- S6 — With no category for the age, or none loaded, the member is registered "Sin categoría" and completed later by editing them.
- S7 — Without a birth date the secretary may choose the category by hand: *"se iba a cargar los socios que no tienen fecha de nacimiento y luego cargar la fecha"*.
- S8 — The secretary may only change the shown category for another of the same discipline that covers the age. As ages never repeat, that means choosing by hand only without a birth date, or while the member holds a retired category.

## Decided while building
- The age is the one of today. A category does not change by itself on a birthday: the edit form proposes the new one, says which one the member had, and saving stores it.
- `members.discipline_categories` maps discipline id to category name; a discipline with no entry has none. Migration 217 copies the old single category into each of the member's disciplines, so nobody loses theirs.
- Names stay copied, as before: renaming a category does not rename it in the members who hold it, and retiring it takes it from nobody.
- A held category the discipline no longer has (all the ones from before this change) is kept on edit until the secretary chooses another.
- A retired category does not reserve its ages, so its replacement can be created. Reactivating it is refused while another active one has any of them. Its name stays reserved within the discipline.
- A category without a discipline can be given one by editing it.
- If the categories change while an enrollment is being filled in, the server refuses it, and the screen returns to step 2 with the categories loaded again and the draft kept. Nothing is charged.

## Tasks
- [x] T1 — Migration 217 and the discipline of a category: validation, repeated ages, API.
- [x] T2 — Categories per discipline in members, seed and importers.
- [x] T3 — Configuración, Categorías: discipline in the form and the table.
- [x] T4 — Enrollment step 2, edit form, member record, list and entrance.
- [x] T5 — Full suites and an end-to-end walk on a throwaway copy of the database, dropped afterwards.

## Evidence
- 2026-12-30: backend 3252 + 25 tests, frontend 1597, types clean in both packages.
- On a copy of the club database: migration 217 kept the category of the 7 members and left the 5 categories without a discipline. Creating a category with its discipline, the refusals (repeated age, repeated name, no discipline), an enrollment with two disciplines, going back to correct the birth date, and editing a member who holds an old category all behaved as specified.

## Next step
Migration 217 was applied to the club database on 2026-12-30, after a backup. The owners add the rule to the model PDF, which says nothing about age categories.
