# Member enrollment without orphans

*(The file keeps its original name; the feature was planned as a single transaction and settled on compensation. The reasoning is in L5.)*

**Objective.** Registering a new member never leaves a member behind without their enrollment payment, so the rule the club already relies on — "a member who has paid anything was already enrolled" — holds in every failure the counter can actually produce.
**Branch.** `JoakoG`. **Delivery strategy.** `ask-on-risk`. **Test runner.** Vitest per package (`pnpm --dir backend exec vitest run`, `pnpm --dir frontend exec vitest run`).

## Specs

**S1 — The club rule, stated by the user (2026-12-23).** *"la secretaria solo puede cargar un nuevo socio si paga la cuota completa + la inscripcion en el momento en que la secretaria lo registra"*. Registering a new member and collecting their enrollment are one act, not two.

**S2 — Atomic.** The member row and the enrollment payment are written in ONE database transaction. If either fails, nothing is written: no member, no payment, no receipt number consumed that would leave a gap.

**Scope corrected twice on 2026-12-23. The second correction stands: the transaction must cover the members row, the memberships AND the payment.** `register` validates the requested concepts against what the member owes (`assertOffered`, `payment.service.ts:328`), and the owed activity fees are derived from the member's memberships. A member created inside the transaction whose memberships are still an outside follow-up owes no activity fee yet, so collecting it would be refused with `Not owed`. Today this works only because the two calls are sequential: `createMember` finishes writing the memberships before the payment is ever posted.

**The first, withdrawn correction** read: the transaction covers the members row and the payment, not the memberships — `memberService.create` already writes only the members row inside its transaction (`member.service.ts:151-165`); the memberships and the audit entry are deliberate best-effort follow-ups whose failure is logged rather than raised and repaired by the startup reconcile (`member.service.ts:118-121`). Pulling them in is separate surgery on the discipline-history path and is not needed for S3: the state this feature must make unreachable is "a member exists with no payment", and the members row plus the payment is exactly that state.

**S3 — No orphan member.** The state that makes the hole reachable must become unreachable: a member who exists with no payment at all. Today `EnrollmentScreen.tsx` calls `createMember` (line 154) and then `registerPayment` (line 171); when the second fails the member is already saved, and the screen tells the secretary *"El socio se guardó (N° …), pero el cobro no se pudo registrar. Reintentá el cobro o cobralo después desde la sección Cobros"* (`EnrollmentPaymentStep.tsx:62`). From Cobros the "Inscripción (socio nuevo)" box is unchecked by default, so one ordinary cobro drops the enrollment for good.

**S4 — Approved rules unchanged.** The derivation stays exactly as it is. `enrollmentOpen` keeps deciding by "did this member pay anything?" (`payment.service.ts:229`), and the pinned behaviour of `describe('enrollment is charged only to a new member')` (`backend/tests/payments/payment.rules.test.ts:21`) must still hold. This feature removes the state that broke the assumption; it does not rewrite the assumption. No existing payment test may need its expectation changed — only additions are allowed there.

**S5 — The alta screen uses it.** The enrollment flow calls the single endpoint. Its failure handling collapses accordingly: there is no "member saved but uncollected" state left to recover from, so the secretary retries the whole act.

**S6 — Errors stay legible.** A duplicate DNI, a validation error and a failed collection must each still reach the secretary with the Spanish copy they have today, and must be told apart: the secretary needs to know whether to fix the data or retry the charge.

## Open, not in this feature

**O1 — Members created outside the alta.** Members already in the database with no payment (imported, or created before this change) keep the old exposure. Whether to sweep them is the owners' call; nothing here touches existing rows.

## Design

A thin orchestrator owns the whole act: it creates the member, registers the enrollment payment, and when the payment fails it removes the member it just created. The two writes stay as they are, so neither module's transaction handling is touched.

**The removal is narrow, and the narrowness is the design, not a detail.** It runs only on the member this very request created, and only after reading that the member has no payment at all. There is no HTTP route for it and no general delete: the only caller is the orchestrator, holding the id `create` just returned. If either condition fails, it removes nothing, logs, and the caller still learns the collection failed.

Deleting a member leaves nothing dangling except its memberships: there is no foreign key from `memberships` to `members` (checked across the migrations), and no standing rows exist yet, because standings are written by the payments module and this member never got that far. So the compensation removes the member first — that is the row that makes the hole — and its memberships after. Audit entries are a log and are never removed; the compensation adds its own.

**What this does not cover, stated plainly:** the process dying between the two writes. That window is milliseconds wide and needs no handling of its own, because the detection below makes its result visible instead of silent.

## Tasks

- [x] T1 — The orchestrator (S1, S2, S3): `backend/src/modules/enrollment/enrollment.service.ts` creates the member, registers the payment and undoes the member when the collection fails, with `members.removeNewlyCreated` and `memberships.removeForMember` as its narrow removals. Route: inline. Evidence: 6 orchestration tests and 4 guard tests, 351 passing across `tests/enrollment tests/members tests/memberships`, backend typecheck clean. **Not test-first:** the service was written before its tests, so there was no RED. The guard tests were instead checked by mutation — replacing the identity guard with `if (!stored)` fails exactly the two tests that pin it, restored afterwards — so they are known not to be vacuous. The orchestration tests have no such check and are weaker evidence.
- [x] T2 — Its endpoint (S5, S6): `POST /api/enrollment`, mounted with both `members:write` and `payments:collect`, answering `{ member, payment }`. The stage is explicit, because a duplicate DNI and a refused charge are both `ConflictError` and both 409: the service wraps a collection failure in `EnrollmentCollectionError`, and the error handler answers the refusal it carries plus `stage: 'collection'`. The handler's mapping was pulled into `describeFailure` so every other answer is byte-for-byte what it was. The route never reads `registration` from the body. Route: inline. Evidence: 12 enrollment tests, **2802 backend tests across 181 files**, typecheck clean.
- [x] T3 — Detection (S2): `uncollectedMembers()` and `GET /api/enrollment/uncollected` answer the active members with no live payment; an annulled payment settles nothing, so such a member still counts. Reading it needs only `members:read`, so the route is not behind the collect capability. Route: inline. Evidence: 4 service tests and 1 route test, 17 enrollment tests.
- [x] T4 — The alta screen uses it (S3, S5): `registerEnrollment` replaces the two calls, and `ApiError` now carries `stage` so a failed collection is told from a data error without reading the message. The `savedMember` state, the "Reintentar cobro" button, the "Ir al socio" escape and the "El socio se guardó…" notice are gone with the state they recovered from. Route: inline. Evidence: 23 enrollment screen tests, frontend typecheck clean.
- [x] T5 — Docs: the "New member" row of `docs/team-handoff.md` records the one act, the compensation and its guard, what it does not cover, and the detection read. Route: inline.

## Log

**L1 — The user's original request (2026-12-23), verbatim.**

> si el socio esta activo porque se muestra la opcion Inscripcion? Esto deberia mostrarse solo para los socios dados de baja

Answered with evidence: the premise does not hold. Enrollment is offered to a new member who has not paid it yet and to a deregistered one re-registering (`payment.types.ts:58`, `payment.service.ts:229`); the label itself reads "(socio nuevo)".

**L2 — The user corrected the scope (2026-12-23), verbatim.**

> es que esto paso porque lo creamos a mano con sql, la secretaria solo puede cargar un nuevo socio si paga la cuota completa + la inscripcion en el momento en que la secretaria lo registra

Verified and correct for the happy path: "Crear socio" creates the member and registers the payment together, and the skip button ("Ir al socio") only appears once a collection has already failed (`EnrollmentPaymentStep.tsx:112`). The member of this test session was created by direct SQL and is not a realistic case.

**L3 — Where the hole actually survives (2026-12-23).** The two writes are not atomic, so the recovery path the screen itself documents produces a member with no payment, and from there the enrollment can be lost silently. The decision was to close the cause rather than the symptom: the alternative considered and rejected was changing `enrollmentOpen` to ask "was the enrollment concept paid?", which would have forced rewriting approved tests and left the orphan member possible.

**L4 — The user chose the atomic alta (2026-12-23), verbatim.**

> Dale, atómica

**L5 — Scope reversed to compensation, with the user's decision (2026-12-23).** Mapping the wiring showed the atomic route cost far more than it looked: neither service accepts a transaction client, every repository captures the pool at construction, and — found while designing — the memberships had to join the transaction too, because `assertOffered` validates the activity fee against memberships that would still be an outside follow-up. That made it three repository ports plus the discipline-history path, permanently, inside the two modules that move money. Weighed against it: an orphan member costs one unbilled enrollment, while a regression in the payments module costs wrong charges to real members, and the second is both worse and likelier than a mid-request crash. The recommendation changed on that evidence and the user chose:

> Dale, compensación

The guard the user approved in the same breath: the removal touches only the member that request created, only when it has no payment, never a general delete; plus a read that makes any escape visible.
