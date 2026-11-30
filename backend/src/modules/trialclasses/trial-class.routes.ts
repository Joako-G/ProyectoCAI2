import { Router } from 'express';
import { requireCapability } from '../../middlewares/require-role.js';
import type { Authenticator } from '../auth/auth.session.js';
import type { TrialClassReceiptService } from './trial-class.receipt.js';
import type { TrialClassService } from './trial-class.service.js';

// Mounted at /api/payments/trial-classes behind requireCapability('payments:read'); each write route adds its own capability.
// The user who charges or annuls is always the signed-in one, never a value from the request body; the price, the teacher
// and the date are decided by the service from the discipline and the clock.
export function createTrialClassRouter(service: TrialClassService, authenticate: Authenticator, receipts?: Pick<TrialClassReceiptService, 'render'>): Router {
  const router = Router();
  const collect = requireCapability(authenticate, 'payments:collect');
  const annul = requireCapability(authenticate, 'payments:annul');

  router.get('/', async (request, response) => {
    response.json(await service.list(request.query));
  });

  // Registered before '/:id' so the extension is never read as part of an id. An annulled trial class still has a receipt, marked ANULADO.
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

  router.get('/:id', async (request, response) => {
    response.json(await service.getById(String(request.params.id)));
  });

  // 201 for a replayed request too, like POST /api/payments: the client gets the one record either way.
  router.post('/', collect, async (request, response) => {
    response.status(201).json(await service.charge(request.body, authenticate(request)!.id));
  });

  router.post('/:id/annul', annul, async (request, response) => {
    const reason = (typeof request.body === 'object' && request.body !== null ? (request.body as Record<string, unknown>).reason : undefined);
    response.json(await service.annul(String(request.params.id), reason, authenticate(request)!.id));
  });

  return router;
}
