import { Router } from 'express';
import { requireCapability } from '../../middlewares/require-role.js';
import type { Authenticator } from '../auth/auth.session.js';
import { NotFoundError } from '../../shared/errors.js';
import type { FeeBenefit } from './fee-benefit.js';
import type { PaymentService } from './payment.service.js';
import type { ReceiptPdfService } from './receipt.service.js';
import { parseActivityPauseBody, parseAnnulBody, parseEnrollmentPreviewBody, parsePreviewBody, parseReceiptNumber, parseRegisterBody } from './payment.validation.js';

/** The scholarships port: what a kind of scholarship would cover for someone who is not a member yet. */
export interface NewMemberBenefits {
  benefitForNewMember(typeId: string): Promise<FeeBenefit>;
}

// Mounted behind requireCapability('payments:read'); each write route adds its own capability.
// The actor of a payment or annulment is always the signed-in user, never a value from the request body.
export function createPaymentRouter(service: PaymentService, authenticate: Authenticator, receipts?: Pick<ReceiptPdfService, 'render'>, scholarships?: NewMemberBenefits): Router {
  const router = Router();
  const collect = requireCapability(authenticate, 'payments:collect');
  const annul = requireCapability(authenticate, 'payments:annul');

  router.get('/members/:memberId/account', async (request, response) => {
    response.json(await service.account(request.params.memberId));
  });

  router.get('/members/:memberId', async (request, response) => {
    response.json(await service.history(request.params.memberId));
  });

  router.get('/receipts/:receiptNumber', async (request, response) => {
    response.json(await service.getReceipt(parseReceiptNumber(request.params.receiptNumber)));
  });

  // The same PDF the welcome email attaches. An annulled payment still has a receipt, marked ANULADO.
  if (receipts) {
    router.get('/:id/receipt.pdf', async (request, response) => {
      const pdf = await receipts.render(String(request.params.id));
      response.status(200);
      response.setHeader('Content-Type', 'application/pdf');
      response.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
      response.setHeader('Content-Length', String(pdf.content.length));
      response.setHeader('Cache-Control', 'no-store');
      response.end(pdf.content);
    });
  }

  router.post('/preview', collect, async (request, response) => {
    const { memberId, concepts, registration } = parsePreviewBody(request.body);
    response.json(await service.preview(memberId, concepts, registration ? { registration } : {}));
  });

  router.post('/enrollment-preview', collect, async (request, response) => {
    const { disciplineIds, classes, scholarshipTypeId } = parseEnrollmentPreviewBody(request.body);
    if (scholarshipTypeId !== undefined && !scholarships) throw new NotFoundError('Scholarship type not found');
    const benefit = scholarshipTypeId === undefined ? undefined : await scholarships!.benefitForNewMember(scholarshipTypeId);
    response.json(await service.previewEnrollment(disciplineIds, classes, benefit));
  });

  router.post('/', collect, async (request, response) => {
    const { memberId, ...input } = parseRegisterBody(request.body);
    response.status(201).json(await service.register(memberId, input, authenticate(request)!.id));
  });

  // A secretary marks a month as without activity for one discipline, or undoes the mark. The actor is the signed-in
  // user. The month is optional in both and means the current one when absent; the service checks it is still owed.
  router.post('/members/:memberId/activity-pauses', collect, async (request, response) => {
    const { disciplineId, period } = parseActivityPauseBody(request.body);
    response.status(201).json(await service.markActivityPause(String(request.params.memberId), disciplineId, authenticate(request)!.id, period));
  });

  router.delete('/members/:memberId/activity-pauses/:disciplineId', collect, async (request, response) => {
    const period = request.query.period === undefined ? undefined : String(request.query.period);
    await service.undoActivityPause(String(request.params.memberId), String(request.params.disciplineId), authenticate(request)!.id, period);
    response.status(204).end();
  });

  router.post('/:id/annul', annul, async (request, response) => {
    const { reason } = parseAnnulBody(request.body);
    response.json(await service.annul(String(request.params.id), reason, authenticate(request)!.id));
  });

  return router;
}
