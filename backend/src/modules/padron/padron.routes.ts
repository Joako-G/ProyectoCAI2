import { Router } from 'express';
import { parsePadronQuery } from './padron.validation.js';
import type { PadronService } from './padron.service.js';

// Mounted behind requireCapability('members:read'). The padron only reads: there is no write route.
export function createPadronRouter(service: Pick<PadronService, 'list'>): Router {
  const router = Router();

  router.get('/', async (request, response) => {
    response.json(await service.list(parsePadronQuery(request.query)));
  });

  return router;
}
