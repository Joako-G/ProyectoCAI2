import { Router } from 'express';
import type { StandingService } from './standing.service.js';

export type StandingApi = Pick<StandingService, 'debtors' | 'history'> & {
  /** Runs the daily steps now and answers the standing run. */
  refresh(): Promise<{ evaluatedAt: string; changed: number }>;
};

// Mounted behind requireCapabilityByMethod: reading needs notices:read (whoever sees the debt notices), the refresh needs standings:refresh.
// The refresh is not audited: it only rewrites the derived read model, like the daily run, and decides nothing.
export function createStandingRouter(service: StandingApi): Router {
  const router = Router();

  router.get('/debtors', async (_request, response) => {
    response.json(await service.debtors());
  });

  router.get('/members/:memberId/history', async (request, response) => {
    response.json({ history: await service.history(request.params.memberId) });
  });

  router.post('/refresh', async (_request, response) => {
    response.json(await service.refresh());
  });

  return router;
}
