import { Router } from 'express';
import { requireCapability } from '../../middlewares/require-role.js';
import type { Authenticator } from '../auth/auth.session.js';
import type { RentalReceiptService } from './rental.receipt.js';
import type { RentalService } from './rental.service.js';

// Mounted at /api/rentals behind requireCapability('payments:read'); each write route adds its own capability: the
// catalogs need rentals:manage (head secretary), a charge payments:collect and an annulment payments:annul.
// The user who changes anything is always the signed-in one, never a value from the request body; the names, the default
// amount, the date and the receipt number of a charge are decided by the service from the catalog and the clock.
export function createRentalRouter(service: RentalService, authenticate: Authenticator, receipts?: Pick<RentalReceiptService, 'render'>): Router {
  const router = Router();
  const manage = requireCapability(authenticate, 'rentals:manage');
  const collect = requireCapability(authenticate, 'payments:collect');
  const annul = requireCapability(authenticate, 'payments:annul');
  const actor = (request: Parameters<Authenticator>[0]) => authenticate(request)!.id;
  const { catalog, charges } = service;

  router.get('/spaces', async (_request, response) => void response.json(await catalog.listSpaces()));
  router.post('/spaces', manage, async (request, response) => void response.status(201).json(await catalog.createSpace(request.body, actor(request))));
  router.put('/spaces/:id', manage, async (request, response) => void response.json(await catalog.updateSpace(String(request.params.id), request.body, actor(request))));
  router.post('/spaces/:id/deactivate', manage, async (request, response) => void response.json(await catalog.deactivateSpace(String(request.params.id), actor(request))));
  router.post('/spaces/:id/reactivate', manage, async (request, response) => void response.json(await catalog.reactivateSpace(String(request.params.id), actor(request))));

  router.get('/tenants', async (_request, response) => void response.json(await catalog.listTenants()));
  router.post('/tenants', manage, async (request, response) => void response.status(201).json(await catalog.createTenant(request.body, actor(request))));
  router.put('/tenants/:id', manage, async (request, response) => void response.json(await catalog.updateTenant(String(request.params.id), request.body, actor(request))));
  router.post('/tenants/:id/deactivate', manage, async (request, response) => void response.json(await catalog.deactivateTenant(String(request.params.id), actor(request))));
  router.post('/tenants/:id/reactivate', manage, async (request, response) => void response.json(await catalog.reactivateTenant(String(request.params.id), actor(request))));

  router.get('/agreements', async (_request, response) => void response.json(await catalog.listAgreements()));
  router.post('/agreements', manage, async (request, response) => void response.status(201).json(await catalog.createAgreement(request.body, actor(request))));
  router.put('/agreements/:id', manage, async (request, response) => void response.json(await catalog.updateAgreement(String(request.params.id), request.body, actor(request))));
  router.post('/agreements/:id/deactivate', manage, async (request, response) => void response.json(await catalog.deactivateAgreement(String(request.params.id), actor(request))));
  router.post('/agreements/:id/reactivate', manage, async (request, response) => void response.json(await catalog.reactivateAgreement(String(request.params.id), actor(request))));

  router.get('/charges', async (request, response) => void response.json(await charges.list(request.query)));
  // Registered before '/charges/:id' so the extension is never read as part of an id. An annulled charge still has a receipt, marked ANULADO.
  if (receipts) {
    router.get('/charges/:id/receipt.pdf', async (request, response) => {
      const pdf = await receipts.render(String(request.params.id));
      response.status(200);
      response.setHeader('Content-Type', 'application/pdf');
      response.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
      response.setHeader('Content-Length', String(pdf.content.length));
      response.setHeader('Cache-Control', 'no-store');
      response.end(pdf.content);
    });
  }

  router.get('/charges/:id', async (request, response) => void response.json(await charges.getById(String(request.params.id))));

  // 201 for a replayed request too, like POST /api/payments: the client gets the one record either way.
  router.post('/charges', collect, async (request, response) => void response.status(201).json(await charges.charge(request.body, actor(request))));

  router.post('/charges/:id/annul', annul, async (request, response) => {
    const reason = typeof request.body === 'object' && request.body !== null ? (request.body as Record<string, unknown>).reason : undefined;
    response.json(await charges.annul(String(request.params.id), reason, actor(request)));
  });

  return router;
}
