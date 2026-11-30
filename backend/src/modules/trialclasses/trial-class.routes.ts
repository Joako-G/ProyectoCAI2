import { Router } from 'express';
import { requireCapability } from '../../middlewares/require-role.js';
import type { Authenticator } from '../auth/auth.session.js';
import type { TrialClassService } from './trial-class.service.js';

// Mounted at /api/payments/trial-classes behind requireCapability('payments:read'); each write route adds its own capability.
// The user who charges or annuls is always the signed-in one, never a value from the request body; the price, the teacher
// and the date are decided by the service from the discipline and the clock.
export function createTrialClassRouter(service: TrialClassService, authenticate: Authenticator): Router {
  const router = Router();
  const collect = requireCapability(authenticate, 'payments:collect');
  const annul = requireCapability(authenticate, 'payments:annul');

  router.get('/', async (request, response) => {
    response.json(await service.list(request.query));
  });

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
