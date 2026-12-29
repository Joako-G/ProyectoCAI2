import { Router } from 'express';
import type { Authenticator } from '../auth/auth.session.js';
import type { CampSeasonService } from './camp-season.service.js';
import { parseCampSeason } from './camp-season.validation.js';

// The actor of every change is the signed-in user, never a value from the request body.
export function createCampSeasonRouter(service: CampSeasonService, authenticate: Authenticator): Router {
  const router = Router();

  router.get('/season', async (_request, response) => {
    response.json(await service.get());
  });

  router.put('/season', async (request, response) => {
    response.json(await service.replace(parseCampSeason(request.body), authenticate(request)!.id));
  });

  return router;
}
