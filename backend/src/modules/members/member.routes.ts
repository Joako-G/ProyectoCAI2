import { Router } from 'express';
import { ValidationError } from '../../shared/errors.js';
import type { Authenticator } from '../auth/auth.session.js';
import type { MemberService } from './member.service.js';
import type { Member, MemberListQuery, MemberStatus } from './member.types.js';

function parseListQuery(query: Record<string, unknown>): MemberListQuery {
  const { search, status, disciplineId, consent } = query;
  // An empty value (`?status=`) comes from a cleared filter and means "no filter".
  if (status !== undefined && status !== '' && status !== 'active' && status !== 'inactive') {
    throw new ValidationError({ status: 'Status must be "active" or "inactive"' });
  }
  if (consent !== undefined && consent !== '' && consent !== 'missing') {
    throw new ValidationError({ consent: 'Consent must be "missing"' });
  }
  return {
    search: typeof search === 'string' ? search : '',
    status: status === '' ? undefined : (status as MemberStatus | undefined),
    disciplineId: typeof disciplineId === 'string' && disciplineId !== '' ? disciplineId : undefined,
    consent: consent === 'missing' ? 'missing' : undefined,
  };
}

// A member without consent (every member stored before RNF-09) shows `consent: null`, never an absent field.
const toApi = (member: Member) => ({ ...member, consent: member.consent ?? null });

// The actor of every change is the signed-in user, never a value from the request body.
export function createMembersRouter(service: MemberService, authenticate: Authenticator): Router {
  const router = Router();

  router.get('/', async (request, response) => {
    response.json((await service.list(parseListQuery(request.query))).map(toApi));
  });

  router.get('/:id', async (request, response) => {
    response.json(toApi(await service.getById(request.params.id)));
  });

  router.post('/', async (request, response) => {
    response.status(201).json(toApi(await service.create(request.body, authenticate(request)!.id)));
  });

  router.put('/:id', async (request, response) => {
    response.json(toApi(await service.update(request.params.id, request.body, authenticate(request)!.id)));
  });

  router.post('/:id/deactivate', async (request, response) => {
    response.json(toApi(await service.deactivate(request.params.id, request.body?.reason, authenticate(request)!.id)));
  });

  router.post('/:id/reactivate', async (request, response) => {
    const mistake: unknown = request.body?.mistake;
    if (mistake !== undefined && typeof mistake !== 'boolean') throw new ValidationError({ mistake: 'Must be true or false' });
    response.json(toApi(await service.reactivate(request.params.id, authenticate(request)!.id, { mistake: mistake ?? false })));
  });

  router.post('/:id/consent', async (request, response) => {
    response.status(201).json(toApi(await service.recordConsent(request.params.id, request.body, authenticate(request)!.id)));
  });

  return router;
}
