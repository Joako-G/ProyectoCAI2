import { Router } from 'express';
import { requireCapability } from '../../middlewares/require-role.js';
import type { Authenticator } from '../auth/auth.session.js';
import type { CampEnrollmentService } from './camp-enrollment.service.js';
import type { CampMedicalService } from './camp-medical.service.js';

// Mounted at /api/camp/enrollments behind requireCapability('camp:read'). Writes add camp:manage, and the medical record,
// read or written, adds camp:medical. The actor is always the signed-in user.
export function createCampEnrollmentRouter(service: CampEnrollmentService, medical: CampMedicalService, authenticate: Authenticator): Router {
  const router = Router();
  const manage = requireCapability(authenticate, 'camp:manage');
  const health = requireCapability(authenticate, 'camp:medical');

  router.get('/', async (request, response) => {
    response.json(await service.list(request.query));
  });

  router.post('/', manage, async (request, response) => {
    response.status(201).json(await service.create(request.body, authenticate(request)!.id));
  });

  router.get('/:id', async (request, response) => {
    response.json(await service.getById(String(request.params.id)));
  });

  router.put('/:id', manage, async (request, response) => {
    response.json(await service.update(String(request.params.id), request.body, authenticate(request)!.id));
  });

  router.get('/:id/medical', health, async (request, response) => {
    // Health data is not left in the browser's cache.
    response.setHeader('Cache-Control', 'no-store');
    response.json(await medical.get(String(request.params.id)));
  });

  router.put('/:id/medical', health, async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.json(await medical.save(String(request.params.id), request.body, authenticate(request)!.id));
  });

  return router;
}
