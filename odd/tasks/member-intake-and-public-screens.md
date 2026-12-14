# member-intake-and-public-screens

## Objective
Implement five owner-requested improvements, in order: age/category validation, phone/email validation, a sequential receipt-sending flow, a public screen for face enrollment, and a public screen for the DNI check.

## Decisions (user, 2026-12-13)
- Age ranges per category: Infantil 2-12, Cadete 13-17, Mayor 18+, Vitalicia 65+ (a 65+ member may be Mayor or Vitalicia). Minimum age 2.
- Sources: the approved PDFs define no categories and no minimum age (RF-01, RNF-10 only); these ranges are an owner decision, not a PDF requirement.

## Open questions
- T2: phone rule. Request says 10 digits (e.g. 3884605498); current rule accepts 8-15 digits with optional +. Decide how to treat +54 numbers.
- T3: "presupuesto" exists nowhere in code or PDFs; closest flows are the payment receipt (RF-22) and the welcome message. Confirm which flow is meant.
- T4/T5: face recognition and the public screen are Phase 2 in the Informe but already built; RNF-09 consent applies.

## Tasks
- [x] T1 Age and category validation (backend + frontend + tests). Route: delegated writer. Thresholds: min 2, Cadete 13, adult 18, Vitalicia 65. Seed: Thiago Nieva Infantil -> Cadete. Open: an inconsistent legacy member cannot be edited until the category fits the age; the importer now rejects inconsistent legacy JSON.
- [x] T2 Phone and email format validation (backend + frontend + tests). Phone: exactly 10 digits after stripping spaces/dashes/parentheses (owner request, no +54/0/15). Email: stricter shared pattern, members and users. Open: legacy stored phones/emails that fail the new rule must be fixed before the record can be edited; the untracked local backend/data/members.json has one 13-digit phone.
- [x] T3 Sequential download -> WhatsApp -> finish flow with confirmation (Sonner 2.0.8). ASSUMPTION, not confirmed by the owner: the document is the payment receipt (RF-22), since "presupuesto" exists nowhere. Applied only where receipt PDF and WhatsApp link meet today: the enrollment done screen (ReceiptSendFlow via WelcomeSend). Not checked in a browser; toasts only asserted through a mock.
- [x] T4 Public screen for face enrollment: live framing and 3-2-1 countdown before each of the 3 captures. Finding: live self-view, oval guide, hints and progress already existed on /pantalla-ingreso; only the 3-2-1 countdown was missing (added in useCaptureGuide, opt-in, enabled by useKioskEnrollment). Staff screen mirrors it through the 1 s progress polling (up to 1 s lag). Local staff-side capture has no countdown. Not tried with a real camera.
- [x] T5 Public screen for "Controlar DNI". New SSE event `dni-check` (start/end, no DNI inside), "Controlando tu DNI..." state with an 8 s auto-clear, DNI wording on the idle note and result views. No keypad on the public screen (would put the DNI on a public display; a separate decision if the owner wants it). Open: the idle help line still says "No hace falta el carnet ni el DNI" (pinned by a test); not checked in a browser or on the second monitor.

- [x] T6 Masked DNI entry on the public screen (follow-up of T5). Done: keypad plus physical keyboard, dots only (value kept in a ref, no input element), 30 s inactivity reset, requests carry source 'public-screen' and a server limiter locks a session after 5 unknown DNIs in a row for 60 s (in memory, lost on restart). Recognition pauses while the keypad is open. Open: not checked in a browser or on a touch screen; idle help line still says "No hace falta el carnet ni el DNI"; "Controlando" text still mentions staff. Owner clarification (2026-12-13): the member types their own DNI on the public screen with the digits hidden, like a password, as the alternative to facial recognition. Overrides the T5 decision of building no input there.

## Verification
- Frontend: `pnpm --filter @club-socios/frontend test` and `typecheck`.
- Backend: `pnpm --filter @club-socios/backend test` and `typecheck` (needs Docker db).
- TDD mode: not configured; ordinary functional checks.

## Progress
- Requirements and code mapped (2026-12-13). Nothing implemented yet.
