import { Router } from 'express';
import type { Authenticator } from '../auth/auth.session.js';
import type { CampMedicalService } from './camp-medical.service.js';
import { assertPurgeConfirmed } from './camp-medical.validation.js';

// Mounted at /api/camp/season/medical-purge behind camp:manage and camp:medical. The actor is always the signed-in user.
export function createCampMedicalPurgeRouter(service: CampMedicalService, authenticate: Authenticator): Router {
  const router = Router();

  router.post('/', async (request, response) => {
    assertPurgeConfirmed(request.body);
    response.json({ count: await service.purge(authenticate(request)!.id) });
  });

  return router;
}
