import { Router } from 'express';
import { requireCapability } from '../../middlewares/require-role.js';
import { ValidationError } from '../../shared/errors.js';
import type { Authenticator } from '../auth/auth.session.js';
import type { Member, MemberCreateInput } from '../members/member.types.js';
import type { ChargeConcept } from '../payments/charge.types.js';
import type { PaymentMethod } from '../payments/payment.types.js';
import type { EnrollmentScholarship, EnrollmentService } from './enrollment.service.js';

const toApi = (member: Member) => ({ ...member, consent: member.consent ?? null });

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ValidationError({ body: 'Must be an object' });
  }
  return value as Record<string, unknown>;
}

/**
 * The collection of a registration. `registration` is never read from the body: this endpoint only ever registers
 * a first-time member, so the service decides the enrollment date, as it does for every other payment.
 */
function parsePayment(body: Record<string, unknown>) {
  const payment = asRecord(body.payment);
  if (!Array.isArray(payment.concepts)) throw new ValidationError({ concepts: 'Must be a list' });
  return {
    concepts: payment.concepts as ChargeConcept[],
    method: payment.method as PaymentMethod,
    registration: {},
    ...(payment.requestId === undefined ? {} : { requestId: payment.requestId as string }),
  };
}

/**
 * Registering a new member: their data and their enrollment collection arrive together, because the club only
 * takes on a member who pays on the spot. A failure anywhere leaves nothing stored.
 */
export function createEnrollmentRouter(service: EnrollmentService, authenticate: Authenticator): Router {
  const router = Router();
  // Mounted behind members:read / members:write by method; registering also collects, so it adds that capability.
  const collect = requireCapability(authenticate, 'payments:collect');

  // The members who were never collected, so an enrollment that escaped is visible instead of silent.
  router.get('/uncollected', async (_request, response) => {
    response.json((await service.uncollectedMembers()).map(toApi));
  });

  router.post('/', collect, async (request, response) => {
    const body = asRecord(request.body);
    // Handed over as it arrived, like `POST /api/members`: the member service owns every field rule.
    // The scholarship starts the month they enroll; the scholarships module owns its field rules too.
    const scholarship = body.scholarship === undefined ? undefined : (asRecord(body.scholarship) as unknown as EnrollmentScholarship);
    const enrolled = await service.registerNewMember(body.member as MemberCreateInput, parsePayment(body), authenticate(request)!.id, scholarship);
    response.status(201).json({ member: toApi(enrolled.member), payment: enrolled.payment });
  });

  return router;
}
