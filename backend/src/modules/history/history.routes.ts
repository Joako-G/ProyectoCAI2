import { Router } from 'express';
import type { HistoryService } from './history.service.js';

// A query value that is missing, repeated or structured reads as undefined, so the service rejects it as invalid.
const queryText = (value: unknown) => (typeof value === 'string' ? value : undefined);

// Mounted behind requireCapability('reports:read'). The history only reads: there is no write route.
export function createHistoryRouter(service: Pick<HistoryService, 'months' | 'month' | 'search'>): Router {
  const router = Router();

  router.get('/months', async (_request, response) => {
    response.json(await service.months());
  });

  router.get('/months/:period', async (request, response) => {
    response.json(await service.month(request.params.period));
  });

  router.get('/search', async (request, response) => {
    response.json(await service.search(queryText(request.query.q)));
  });

  return router;
}
