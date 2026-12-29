import { Router } from 'express';
import { requireCapability } from '../../middlewares/require-role.js';
import type { Authenticator } from '../auth/auth.session.js';
import type { CampChargeDeliveryService } from './camp-charge.delivery.js';
import type { CampChargeReceiptService } from './camp-charge.receipt.js';
import type { CampChargeService } from './camp-charge.service.js';

// Mounted at /api/camp/charges behind requireCapability('camp:read'). Taking money and annulling it use the same
// capabilities as the other charges: payments:collect and payments:annul. The actor is always the signed-in user, and
// the price and the date are decided by the service.
export function createCampChargeRouter(
  service: CampChargeService,
  authenticate: Authenticator,
  receipts: Pick<CampChargeReceiptService, 'render'>,
  delivery?: CampChargeDeliveryService,
): Router {
  const router = Router();
  const collect = requireCapability(authenticate, 'payments:collect');
  const annul = requireCapability(authenticate, 'payments:annul');

  router.get('/', async (request, response) => {
    response.json(await service.list(request.query));
  });

  // An annulled charge still has a receipt, marked ANULADO.
  router.get('/:id/receipt.pdf', async (request, response) => {
    const pdf = await receipts.render(String(request.params.id));
    response.status(200);
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
    response.setHeader('Content-Length', String(pdf.content.length));
    response.setHeader('Cache-Control', 'no-store');
    response.end(pdf.content);
  });

  if (delivery) {
    // The links that open WhatsApp with the message for each parent. They carry phones, so nothing may cache them.
    router.get('/:id/whatsapp', async (request, response) => {
      response.setHeader('Cache-Control', 'no-store');
      response.json(await delivery.forCharge(String(request.params.id)));
    });
  }

  router.get('/:id', async (request, response) => {
    response.json(await service.getById(String(request.params.id)));
  });

  // 201 for a replayed request too, like the other charges: the client gets the one record either way.
  router.post('/', collect, async (request, response) => {
    response.status(201).json(await service.charge(request.body, authenticate(request)!.id));
  });

  router.post('/:id/annul', annul, async (request, response) => {
    const reason = typeof request.body === 'object' && request.body !== null ? (request.body as Record<string, unknown>).reason : undefined;
    response.json(await service.annul(String(request.params.id), reason, authenticate(request)!.id));
  });

  return router;
}
