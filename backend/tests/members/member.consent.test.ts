import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { CURRENT_CONSENT_TEXT_VERSION } from '../../src/modules/members/member.consent.js';
import { createMemberService } from '../../src/modules/members/member.service.js';
import type { MemberService } from '../../src/modules/members/member.service.js';
import { createTestUsers, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { fakeCategoryLookup, adultInput, createMemberRepository, createTestContext, fakeDisciplineLookup, minorInput, paperConsent, storeMembers, TODAY, virtualConsent } from './helpers.js';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  vi.restoreAllMocks();
  while (cleanups.length > 0) await cleanups.pop()!();
});

async function startApi(service: MemberService) {
  const users = await createTestUsers();
  cleanups.push(users.cleanup);
  const server: Server = await listenOnFetchSafePort(createApp({ memberService: service, ...users.app }));
  cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const cookies = {
    head_secretary: await signIn(baseUrl, 'head_secretary'),
    secretary: await signIn(baseUrl, 'secretary'),
    teacher: await signIn(baseUrl, 'teacher'),
  };
  const send = (method: string, path: string, body?: unknown, role: keyof typeof cookies = 'head_secretary') =>
    fetch(`${baseUrl}${path}`, {
      method,
      headers: { 'content-type': 'application/json', cookie: cookies[role] },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { send };
}

const withoutConsent = () => {
  const { consent: _consent, ...input } = adultInput;
  return input;
};

describe('registering a member requires consent (RNF-09)', () => {
  it('refuses a member without consent, naming the consent field', async () => {
    const { service } = await createTestContext();
    const { send } = await startApi(service);

    const response = await send('POST', '/api/members', withoutConsent());

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toBe('validation_error');
    expect(body.fieldErrors.consent).toMatch(/consent/i);
    expect(await service.list()).toEqual([]);
  });

  it.each([
    ['an unknown form', { form: 'oral' }],
    ['a virtual consent without the text version', { form: 'virtual', accepted: true }],
    ['a virtual consent of an old text version', { form: 'virtual', textVersion: 'draft-2020-01', accepted: true }],
    ['a virtual consent that was not accepted', { form: 'virtual', textVersion: CURRENT_CONSENT_TEXT_VERSION, accepted: false }],
    ['a virtual consent without acceptance', { form: 'virtual', textVersion: CURRENT_CONSENT_TEXT_VERSION }],
    ['a paper consent without a date', { form: 'paper' }],
    ['a paper consent with a date that is not real', { form: 'paper', givenOn: '2026-02-31' }],
    ['a paper consent signed in the future', { form: 'paper', givenOn: '2026-10-06' }],
    ['a consent that is not an object', 'yes'],
  ])('refuses %s', async (_name, consent) => {
    const { service } = await createTestContext();
    const { send } = await startApi(service);

    const response = await send('POST', '/api/members', { ...adultInput, consent });

    expect(response.status).toBe(400);
    expect((await response.json()).fieldErrors.consent).toBeTruthy();
    expect(await service.list()).toEqual([]);
  });

  it('reports the consent error together with the other field errors', async () => {
    const { service } = await createTestContext();
    const { send } = await startApi(service);

    const response = await send('POST', '/api/members', { ...withoutConsent(), dni: '12' });

    expect(Object.keys((await response.json()).fieldErrors)).toEqual(expect.arrayContaining(['dni', 'consent']));
  });

  it('stores a virtual consent given on the registration day, with the text version and who recorded it', async () => {
    const { service } = await createTestContext();
    const { send } = await startApi(service);

    const response = await send('POST', '/api/members', { ...adultInput, consent: { ...virtualConsent, givenOn: '2020-01-01' } });

    expect(response.status).toBe(201);
    const member = await response.json();
    expect(member.consent).toEqual({
      form: 'virtual',
      textVersion: CURRENT_CONSENT_TEXT_VERSION,
      givenOn: '2026-10-05',
      recordedBy: expect.any(String),
      recordedAt: TODAY.toISOString(),
    });
    expect((await (await send('GET', `/api/members/${member.id}`)).json()).consent).toEqual(member.consent);
  });

  it('stores a paper consent with the date on the signed form and no text version', async () => {
    const { service } = await createTestContext();
    const { send } = await startApi(service);

    const response = await send('POST', '/api/members', { ...minorInput, consent: { form: 'paper', givenOn: '2026-10-05' } });

    expect(response.status).toBe(201);
    const { consent } = await response.json();
    expect(consent).toMatchObject({ form: 'paper', givenOn: '2026-10-05' });
    expect(consent).not.toHaveProperty('textVersion');
  });

  it('shows consent null for a member stored before consent existed, on the record and in the list', async () => {
    const { service, repository } = await createTestContext();
    const created = await service.create(adultInput, 'user-1');
    const { consent: _consent, ...legacy } = created;
    await storeMembers(repository, [legacy]);
    const { send } = await startApi(service);

    expect((await (await send('GET', `/api/members/${created.id}`)).json()).consent).toBeNull();
    expect((await (await send('GET', '/api/members')).json())[0].consent).toBeNull();
  });

  it('keeps the consent when the member is edited, and ignores a consent in the edit body', async () => {
    const { service } = await createTestContext();
    const created = await service.create(adultInput, 'user-1');
    const { send } = await startApi(service);

    const response = await send('PUT', `/api/members/${created.id}`, { ...adultInput, lastName: 'Ríos Paz', consent: paperConsent });

    expect((await response.json()).consent).toEqual(created.consent);
  });
});

describe('recording the consent of an existing member', () => {
  async function memberWithoutConsent() {
    const context = await createTestContext();
    const created = await context.service.create(adultInput, 'user-1');
    const { consent: _consent, ...legacy } = created;
    await storeMembers(context.repository, [legacy]);
    return { ...context, id: created.id };
  }

  it('records a paper consent with 201 and the member record carries it', async () => {
    const { service, id } = await memberWithoutConsent();
    const { send } = await startApi(service);

    const response = await send('POST', `/api/members/${id}/consent`, { form: 'paper', givenOn: '2026-09-20' });

    expect(response.status).toBe(201);
    expect((await response.json()).consent).toMatchObject({ form: 'paper', givenOn: '2026-09-20' });
    expect((await (await send('GET', `/api/members/${id}`)).json()).consent).toMatchObject({ form: 'paper', givenOn: '2026-09-20' });
  });

  it('records a virtual consent given today', async () => {
    const { service, id } = await memberWithoutConsent();
    const { send } = await startApi(service);

    const response = await send('POST', `/api/members/${id}/consent`, { form: 'virtual', textVersion: CURRENT_CONSENT_TEXT_VERSION, accepted: true });

    expect(response.status).toBe(201);
    expect((await response.json()).consent).toMatchObject({ form: 'virtual', textVersion: CURRENT_CONSENT_TEXT_VERSION, givenOn: '2026-10-05' });
  });

  it('refuses a second consent with 409 and keeps the first', async () => {
    const { service, id } = await memberWithoutConsent();
    const { send } = await startApi(service);
    await send('POST', `/api/members/${id}/consent`, { form: 'paper', givenOn: '2026-09-20' });

    const again = await send('POST', `/api/members/${id}/consent`, { form: 'paper', givenOn: '2026-10-01' });

    expect(again.status).toBe(409);
    expect((await service.getById(id)).consent).toMatchObject({ givenOn: '2026-09-20' });
  });

  it('refuses an invalid consent with 400, and an unknown member with 404', async () => {
    const { service, id } = await memberWithoutConsent();
    const { send } = await startApi(service);

    const invalid = await send('POST', `/api/members/${id}/consent`, { form: 'paper' });
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).fieldErrors.consent).toBeTruthy();
    expect((await send('POST', '/api/members/missing/consent', { form: 'paper', givenOn: '2026-09-20' })).status).toBe(404);
  });

  it('lets a secretary record it and refuses a teacher with 403', async () => {
    const { service, id } = await memberWithoutConsent();
    const { send } = await startApi(service);
    const body = { form: 'paper', givenOn: '2026-09-20' };

    expect((await send('POST', `/api/members/${id}/consent`, body, 'teacher')).status).toBe(403);
    expect((await service.getById(id)).consent).toBeUndefined();
    expect((await send('POST', `/api/members/${id}/consent`, body, 'secretary')).status).toBe(201);
  });

  it('audits the recording as an update of the consent field, without any personal data', async () => {
    const context = await memberWithoutConsent();
    const record = vi.fn(async () => undefined);
    const service = createMemberService({ categoryLookup: fakeCategoryLookup(), repository: context.repository, disciplineLookup: fakeDisciplineLookup(), audit: { record }, now: () => TODAY });

    await service.recordConsent(context.id, { form: 'paper', givenOn: '2026-09-20' }, 'user-7');

    expect(record).toHaveBeenCalledWith({ actorId: 'user-7', action: 'update', entityType: 'member', entityId: context.id, changedFields: ['consent'] });
  });

  it('audits a refused recording as nothing', async () => {
    const context = await memberWithoutConsent();
    const record = vi.fn(async () => undefined);
    const service = createMemberService({ categoryLookup: fakeCategoryLookup(), repository: context.repository, disciplineLookup: fakeDisciplineLookup(), audit: { record }, now: () => TODAY });

    await expect(service.recordConsent(context.id, { form: 'paper' }, 'user-7')).rejects.toThrow();

    expect(record).not.toHaveBeenCalled();
  });
});

describe('members without consent', () => {
  it('lists only the members that have none with consent=missing', async () => {
    const context = await createTestContext();
    const withConsent = await context.service.create(adultInput, 'user-1');
    const other = await context.service.create({ ...minorInput, dni: '50111999', consent: paperConsent }, 'user-1');
    const { consent: _consent, ...legacy } = other;
    await storeMembers(context.repository, [withConsent, legacy]);
    const { send } = await startApi(context.service);

    const missing = await (await send('GET', '/api/members?consent=missing')).json();
    const all = await (await send('GET', '/api/members?consent=')).json();

    expect(missing.map((member: { id: string }) => member.id)).toEqual([other.id]);
    expect(all).toHaveLength(2);
  });

  it('refuses an unknown consent filter with 400', async () => {
    const { service } = await createTestContext();
    const { send } = await startApi(service);

    const response = await send('GET', '/api/members?consent=given');

    expect(response.status).toBe(400);
    expect((await response.json()).fieldErrors.consent).toBeTruthy();
  });
});

describe('the seed and the importer', () => {
  it('lets the service register without consent only when the caller is exempt, and then keeps a consent it is given', async () => {
    const repository = await createMemberRepository();
    const service = createMemberService({ categoryLookup: fakeCategoryLookup(), repository, disciplineLookup: fakeDisciplineLookup(), audit: { record: async () => undefined }, now: () => TODAY });
    const { consent: _consent, ...bare } = adultInput;

    const exempt = await service.create(bare, 'seed', { consentOptional: true });
    const given = await service.create({ ...minorInput, consent: paperConsent }, 'seed', { consentOptional: true });

    expect(exempt.consent).toBeUndefined();
    expect(given.consent).toMatchObject({ form: 'paper', recordedBy: 'seed' });
  });
});
