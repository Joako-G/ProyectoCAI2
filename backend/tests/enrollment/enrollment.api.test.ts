import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { ConflictError, EnrollmentCollectionError } from '../../src/shared/errors.js';
import type { Role } from '../../src/modules/users/user.types.js';
import { createTestUsers, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';

let baseUrl: string;
let server: Server;
const cookies = {} as Record<Role, string>;
const cleanups: Array<() => Promise<void>> = [];

const MEMBER = { id: 'member-new', memberNumber: '0003', firstName: 'Mateo', lastName: 'Ríos' };
const PAYMENT = { id: 'payment-1', memberId: 'member-new', receiptNumber: 7, total: 60_000 };

/** What the last request handed the service, so the route's own rules can be read off it. */
let received: { member: unknown; payment: unknown; actorId: string } | undefined;
/** What the service does with it; each test sets the case it needs. */
let answer: () => Promise<unknown> = async () => ({ member: MEMBER, payment: PAYMENT });

const BODY = {
  member: { firstName: 'Mateo', lastName: 'Ríos', dni: '43120877' },
  payment: { concepts: [{ kind: 'enrollment' }], method: 'cash', requestId: 'request-1' },
};

beforeEach(async () => {
  const users = await createTestUsers();
  cleanups.push(users.cleanup);
  received = undefined;
  answer = async () => ({ member: MEMBER, payment: PAYMENT });
  const enrollmentService = {
    registerNewMember: async (member: unknown, payment: unknown, actorId: string) => {
      received = { member, payment, actorId };
      return answer();
    },
    uncollectedMembers: async () => [MEMBER],
  } as never;
  server = await listenOnFetchSafePort(createApp({ ...users.app, enrollmentService }));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const role of ['head_secretary', 'secretary', 'teacher'] as const) cookies[role] = await signIn(baseUrl, role);
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  while (cleanups.length > 0) await cleanups.pop()!();
});

function send(role?: Role, body: unknown = BODY) {
  return fetch(`${baseUrl}/api/enrollment`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(role ? { cookie: cookies[role] } : {}) },
    body: JSON.stringify(body),
  });
}

describe('enrollment API', () => {
  it('needs a session and both capabilities', async () => {
    expect((await send()).status).toBe(401);
    expect((await send('teacher')).status).toBe(403);
    expect((await send('secretary')).status).toBe(201);
  });

  it('answers the member and the payment together, with the signed-in user as the actor', async () => {
    const response = await send('secretary');
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ member: { memberNumber: '0003' }, payment: { receiptNumber: 7 } });
    expect(received?.actorId).toBeTruthy();
    expect(received?.member).toEqual(BODY.member);
  });

  // This endpoint only ever registers a first-time member, so the enrollment date is the service's to decide.
  it('always collects as a registration, and never takes one from the body', async () => {
    await send('secretary', { ...BODY, payment: { ...BODY.payment, registration: { enrollmentDate: '2020-01-01' } } });
    expect(received?.payment).toEqual({ concepts: [{ kind: 'enrollment' }], method: 'cash', registration: {}, requestId: 'request-1' });
  });

  // S6: a refused charge and a duplicate DNI are both conflicts, and the screen must not have to tell them apart
  // by reading the message.
  it('marks a failed collection with its stage, keeping the refusal that caused it', async () => {
    answer = async () => { throw new EnrollmentCollectionError(new ConflictError('Already paid: enrollment')); };
    const response = await send('secretary');
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'conflict', message: 'Already paid: enrollment', stage: 'collection' });
  });

  it('leaves a failure of the member data unmarked, so the screen fixes the form instead', async () => {
    answer = async () => { throw new ConflictError('A member with this DNI already exists'); };
    const response = await send('secretary');
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'conflict', message: 'A member with this DNI already exists' });
  });

  // Reading the escapes needs only members:read, so it is not behind the collect capability.
  it('lists the members who were never collected', async () => {
    const response = await fetch(`${baseUrl}/api/enrollment/uncollected`, { headers: { cookie: cookies.secretary } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{ ...MEMBER, consent: null }]);
    expect((await fetch(`${baseUrl}/api/enrollment/uncollected`)).status).toBe(401);
  });

  it('refuses a body without a payment', async () => {
    expect((await send('secretary', { member: BODY.member })).status).toBe(400);
  });
});
