# Padrón (member register)

Objective: a "Padrón" section that lists the club's members with their data, on screen and as PDF. Branch: JoakoG. Delivery strategy: ask-on-risk. Test runner: vitest (frontend), backend package tests (vitest).

## Specs

- S1. Source: team-handoff "Padrón" row: "Build a padrón of former and active students (alumnos y exalumnos), and a padrón of members with more than 6 months of activity. Both can be viewed on screen and downloaded as PDF." The PDFs do not mention a padrón. Owner copy seen at the interview (user's memory): lists all members with first name, last name, phone number, DNI.
- S2. Decided with the user 2026-12-02: ONE padrón, one row per member (not per discipline), instead of two lists. Columns: N°, last name and first name, DNI, phone (kept for now; the user will confirm and it is removed if the club does not want it printed), disciplines, member since, tenure in months, status.
- S3. Former members are listed with status "Baja" and their deactivation date; a status filter (all / active / baja) shows or hides them. Assumption, to be confirmed by the owners.
- S4. Tenure: whole months from `memberSince` to today (active) or to the deactivation date (baja). The minimum is editable, default 6, and a member is listed at 6 or more months. Assumption.
- S5. On screen with search and filters; PDF through the browser print dialog with the club letterhead, as the reports do.
- S6. Read access: `members:read` (secretary, head secretary). No new permission.

## Tasks

- [ ] T1 (S2-S4) backend service `modules/padron`, test first. Route: inline.
- [ ] T2 (S6) route `GET /api/padron`, validation, wiring. Route: inline.
- [ ] T3 (S2) frontend api, hook, types. Route: inline.
- [ ] T4 (S2-S4) frontend screen and filters. Route: inline.
- [ ] T5 (S5) print/PDF and navigation entry. Route: inline.
- [ ] T6 docs, full checks, commits. Route: inline.

## Log

- L1 (2026-12-02, user): "Padrones: el de alumnos y exalumnos, y el de socios con más de 6 meses, para ver en pantalla y descargar en PDF." / "Yo entiendo que tienen que mostrar socios y exsocios con mas de 6 meses de antiguedad." / "solo muestra a todos los socios con sus datos, como ser el nombre, apellido, numero de telefono, dni" / "La columna telefono dejala por el momento, lo consulto y si se tiene que borrar la borramos"
- 2026-12-02: design agreed in chat (one row per member, status filter, editable minimum). Nothing implemented yet.
