# Member consent (RNF-09)

## Objective
Record a member's consent to the processing of personal data (Ley 25.326) at registration, virtual or on paper, and show which existing members still lack it.

## Sources
- RNF-09 (Modelo PDF): privacy and consent.
- Owners, 2026-11-25 (`docs/team-handoff.md`, "RNF-09 consent"): record consent when a member is registered, not only at face enrollment; two forms: a virtual consent accepted in the system, and the paper consent the club already uses; needs a database migration.
- Draft text: `docs/member-consent-draft.md` (Ley 25.326 art. 5 and 6, AAIP legend). The club's paper form (`docs/club-member-agreement.md`) holds rules, not the data clause.
- Work split: item 2 of Joaquín's column. Done by Manu with Joaquín's agreement (user, 2026-12-09).

## Decided
- 2026-12-09, user: the 14 existing members are marked "sin consentimiento" until they sign; they are not assumed to have signed on paper.
- From the draft: either form satisfies the requirement; a new member cannot be registered without consent.

## Working assumptions (revisit if the owners object)
- Record per member: form (`virtual` | `paper`), the text version shown (virtual), the date it was given, who recorded it and when.
- Consent can be recorded later for an existing member from the member record, by the roles that edit members.
- The virtual text is the draft from `docs/member-consent-draft.md` with its `[bracketed]` club data still to be filled in by the club; it carries a version id so a later text does not rewrite what earlier members accepted.
- Recording consent is audited without personal data.
- Withdrawing consent is out of scope for now.

## Constraints
- TDD: ON (`odd/tasks/members-abm.md`). Runner: Vitest per package, plain `pnpm --filter <package> test`; PostgreSQL tests need the Docker database.
- Members live in PostgreSQL (Joaquín's migration, range 200–299; next free number 205).
- Delivery: work-unit commits on `manu`; push and PR are the user's decision.

## Tasks
- [x] T1 — Backend: migration, consent on the member record, required at registration, endpoint to record it later, audit, importer and the consent missing filter. Route: delegated direct writer.
- [x] T2 — Frontend: consent step in "Alta de socio" (virtual text with acceptance, or paper with date), "Sin consentimiento" badge and filter, "Registrar consentimiento" in the member record. Route: same writer, separate commit.
- [x] T3 — Browser check, docs (`team-handoff.md`, work split item 2).

## Progress
- 2026-12-09: feature document created.

- 2026-12-09: T1 done (route: delegated direct writer), commit `0fd392c` `feat(members): require consent at registration and record it later`. RED: 29 of 64 tests failing before the change. GREEN: migration 205 (five consent columns on `members` with a CHECK that they are all set or all empty); `CURRENT_CONSENT_TEXT_VERSION = 'draft-2026-11'`; create requires consent (400 field `consent`), virtual dated the registration day, paper needs a real past date; `POST /api/members/:id/consent` 201, 409 if one exists, audited as `update` with `changedFields ['consent']`; `GET /api/members?consent=missing`; summary `withoutConsent`; importer carries consent. Member-creation paths: the members API (used by "Alta de socio" before the registration payment and by the plain create form) requires it; the seed and the importer are exempt; no public screen creates members.
- 2026-12-09: T2 done (same writer), commit `ce8fbef` `feat(members): ask for consent in Alta de socio and show members without it`. RED: 33 failures. GREEN: consent in the Datos step (virtual text with required acceptance, or paper with the signing date); member record shows the consent or "Sin consentimiento" with "Registrar consentimiento"; "Sin consentimiento" chip and row marker in Socios. The pure helpers and two components were written before their unit tests.
- Writer checks: backend 2369 tests (database tests after dropping leaked test schemas); frontend 1183/1183; typechecks clean; migration 205 applied to the dev DB.
- 2026-12-09: T3 browser check (inline): Socios shows "14 Sin consentimiento" and a marker per row; member 0005 record showed "Sin consentimiento", the dialog showed the full draft text, refused without acceptance ("Marcá que el socio leyó la información y presta su consentimiento."), recorded a paper consent ("en papel (firmado el 09/12/2026)"); "Alta de socio" does not continue without consent ("Elegí cómo se dio el consentimiento."). The test consent on 0005 was removed again in the database; its audit entry remains.

## Next step
Feature complete on `manu`. The club's legal name, address and e-mail still need to replace the brackets in the text (a new text version).
