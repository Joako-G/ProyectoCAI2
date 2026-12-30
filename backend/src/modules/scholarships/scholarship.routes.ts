import { Router, type Request } from 'express';
import { requireCapabilityByMethod } from '../../middlewares/require-role.js';
import { ValidationError } from '../../shared/errors.js';
import type { Authenticator } from '../auth/auth.session.js';
import type { ScholarshipService } from './scholarship.service.js';
import type { ScholarshipType } from './scholarship.types.js';

function parseStatus(status: unknown): ScholarshipType['status'] | undefined {
  // An empty value (`?status=`) comes from a cleared filter and means "no filter".
  if (status === undefined || status === '') return undefined;
  if (status !== 'active' && status !== 'inactive') throw new ValidationError({ status: 'Status must be "active" or "inactive"' });
  return status;
}

function memberIdOf(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') throw new ValidationError({ memberId: 'Required' });
  return value.trim();
}

/**
 * Two halves with their own capabilities: the kinds are configuration, like the prices and the categories, and the
 * grants belong to the member's record. The actor is always the signed-in user, never a value from the body.
 */
export function createScholarshipRouter(service: ScholarshipService, authenticate: Authenticator): Router {
  const actor = (request: Request) => authenticate(request)!.id;

  const types = Router();
  types.get('/', async (request, response) => {
    response.json(await service.listTypes(parseStatus(request.query.status)));
  });
  types.post('/', async (request, response) => {
    response.status(201).json(await service.createType(request.body, actor(request)));
  });
  types.put('/:id', async (request, response) => {
    response.json(await service.updateType(String(request.params.id), request.body, actor(request)));
  });
  // Retired and brought back, never deleted: the scholarships granted keep pointing at their kind.
  types.post('/:id/deactivate', async (request, response) => {
    response.json(await service.deactivateType(String(request.params.id), actor(request)));
  });
  types.post('/:id/reactivate', async (request, response) => {
    response.json(await service.reactivateType(String(request.params.id), actor(request)));
  });

  const grants = Router();
  grants.get('/', async (request, response) => {
    const { memberId } = request.query;
    response.json(await service.list(memberId === undefined || memberId === '' ? undefined : memberIdOf(memberId)));
  });
  grants.post('/', async (request, response) => {
    response.status(201).json(await service.grant(memberIdOf(request.body?.memberId), request.body, actor(request)));
  });
  grants.post('/:id/end', async (request, response) => {
    response.json(await service.end(String(request.params.id), request.body?.through, actor(request)));
  });
  grants.post('/:id/annul', async (request, response) => {
    response.json(await service.annul(String(request.params.id), actor(request)));
  });

  const router = Router();
  // First, so "types" is never read as part of the grants.
  router.use('/types', requireCapabilityByMethod(authenticate, { read: 'config:read', write: 'config:manage' }), types);
  router.use('/', requireCapabilityByMethod(authenticate, { read: 'members:read', write: 'members:write' }), grants);
  return router;
}
