import { afterEach, describe, expect, it } from 'vitest';
import type { AuditRecordInput } from '../../src/modules/audit/audit.types.js';
import { ConflictError, NotFoundError, ValidationError } from '../../src/shared/errors.js';
import { ACTOR as PAYMENT_ACTOR, MEMBER_ID } from '../payments/payment.helpers.js';
import { ACTOR, basket, trackContexts, validBody } from './helpers.js';

const contexts = trackContexts();
afterEach(() => contexts.cleanup());

const charge = (body: Record<string, unknown> = {}) => ({ ...validBody, ...body });

describe('charge', () => {
  it('stores one trial class with the price, lead teacher and discipline name as they are today', async () => {
    const { service, repository } = await contexts.create();

    const created = await service.charge(charge(), ACTOR);

    expect(created).toMatchObject({
      receiptNumber: 1,
      requestId: 'request-0001',
      dni: '30123456',
      firstName: 'Nora',
      lastName: 'Díaz',
      disciplineId: 'basket',
      disciplineName: 'Básquet',
      teacherId: 'teacher-marcos',
      teacherName: 'Marcos Ledesma',
      amount: 3000,
      method: 'cash',
      date: '2026-10-05',
      createdBy: ACTOR,
      createdAt: '2026-10-05T15:00:00.000Z',
    });
    expect(created.id).toEqual(expect.any(String));
    expect(created.annulment).toBeUndefined();
    expect(await repository.list()).toEqual([created]);
  });

  it('keeps the old receipt unchanged when the discipline price, teacher or name change later', async () => {
    const { service, disciplines } = await contexts.create();
    const created = await service.charge(charge(), ACTOR);

    Object.assign(disciplines[0]!, { trialClassPrice: 9000, leadTeacherId: 'teacher-ana', leadTeacher: 'Ana Paz', name: 'Basket' });

    expect(await service.getById(created.id)).toMatchObject({ amount: 3000, teacherId: 'teacher-marcos', teacherName: 'Marcos Ledesma', disciplineName: 'Básquet' });
  });

  it('stores a null teacher id for a discipline whose teachers were typed in as names', async () => {
    const { service } = await contexts.create({ disciplines: [{ ...basket, leadTeacherId: null }] });
    expect(await service.charge(charge(), ACTOR)).toMatchObject({ teacherId: null, teacherName: 'Marcos Ledesma' });
  });

  it('trims the names, strips dots and spaces from the DNI and uses the club date, not the UTC date', async () => {
    const { service } = await contexts.create({ now: () => new Date('2026-10-06T01:30:00Z') });
    const created = await service.charge(charge({ dni: ' 30.123.456 ', firstName: '  Nora ', lastName: ' Díaz  ' }), ACTOR);
    expect(created).toMatchObject({ dni: '30123456', firstName: 'Nora', lastName: 'Díaz', date: '2026-10-05' });
  });

  it('takes the receipt number after the member payments already issued', async () => {
    const { service, payments } = await contexts.create();
    await payments.service.register(MEMBER_ID, { concepts: [{ kind: 'socialFee', period: '2026-10' }], method: 'cash' }, PAYMENT_ACTOR);
    await payments.service.register(MEMBER_ID, { concepts: [{ kind: 'socialFee', period: '2026-09' }], method: 'cash' }, PAYMENT_ACTOR);

    expect((await service.charge(charge(), ACTOR)).receiptNumber).toBe(3);
  });

  it('lets a member take a trial class in a discipline: no member lookup is needed, only a DNI and names', async () => {
    const { service } = await contexts.create();
    expect(await service.charge(charge({ dni: '11222333' }), ACTOR)).toMatchObject({ dni: '11222333' });
  });

  it('records an audit entry naming the record and never the person', async () => {
    const entries: AuditRecordInput[] = [];
    const { service } = await contexts.create({ audit: { record: async (entry) => void entries.push(entry) } });

    const created = await service.charge(charge(), ACTOR);

    expect(entries).toEqual([{ actorId: ACTOR, action: 'create', entityType: 'trial_class', entityId: created.id }]);
    expect(JSON.stringify(entries)).not.toContain('30123456');
    expect(JSON.stringify(entries)).not.toContain('Díaz');
  });
});

describe('charge refusals', () => {
  it('refuses a discipline that does not exist with a 400-class error and writes nothing', async () => {
    const { service, repository } = await contexts.create();
    await expect(service.charge(charge({ disciplineId: 'nope' }), ACTOR)).rejects.toMatchObject({ fieldErrors: { disciplineId: expect.any(String) } });
    expect(await repository.list()).toEqual([]);
  });

  it('refuses an inactive discipline', async () => {
    const { service, repository } = await contexts.create({ disciplines: [{ ...basket, status: 'inactive' }] });
    await expect(service.charge(charge(), ACTOR)).rejects.toThrow(new ConflictError('The discipline is inactive'));
    expect(await repository.list()).toEqual([]);
  });

  it('refuses a discipline without a trial class price', async () => {
    const { trialClassPrice: _price, ...unpriced } = basket;
    const { service, repository } = await contexts.create({ disciplines: [unpriced] });
    await expect(service.charge(charge(), ACTOR)).rejects.toThrow(new ConflictError('The discipline has no trial class price'));
    expect(await repository.list()).toEqual([]);
  });

  it.each([
    ['dni', { dni: '12345' }],
    ['dni', { dni: 30123456 }],
    ['dni', { dni: '123456789' }],
    ['firstName', { firstName: '   ' }],
    ['lastName', { lastName: undefined }],
    ['firstName', { firstName: 'x'.repeat(61) }],
    ['lastName', { lastName: 'x'.repeat(61) }],
    ['disciplineId', { disciplineId: '' }],
    ['method', { method: 'bitcoin' }],
    ['method', { method: undefined }],
    ['requestId', { requestId: 'short' }],
    ['requestId', { requestId: 'x'.repeat(101) }],
  ])('rejects an invalid %s (%j) naming the field', async (field, override) => {
    const { service, repository } = await contexts.create();
    const error = await service.charge(charge(override), ACTOR).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ValidationError);
    expect(Object.keys((error as ValidationError).fieldErrors)).toContain(field);
    expect(await repository.list()).toEqual([]);
  });

  it('reports every invalid field at once', async () => {
    const { service } = await contexts.create();
    const error = (await service.charge({}, ACTOR).catch((caught: unknown) => caught)) as ValidationError;
    expect(Object.keys(error.fieldErrors).sort()).toEqual(['disciplineId', 'dni', 'firstName', 'lastName', 'method', 'requestId']);
  });

  it('accepts each of the four payment methods', async () => {
    const { service } = await contexts.create({ disciplines: [{ ...basket, trialClassLimit: 10 }] });
    for (const method of ['cash', 'debit', 'qr', 'transfer']) {
      expect(await service.charge(charge({ method, requestId: `request-${method}` }), ACTOR)).toMatchObject({ method });
    }
  });
});

describe('limit per person and discipline', () => {
  it('refuses the third trial class of the same DNI in the same discipline (default limit 2)', async () => {
    const { service, repository } = await contexts.create();
    await service.charge(charge({ requestId: 'request-0001' }), ACTOR);
    await service.charge(charge({ requestId: 'request-0002' }), ACTOR);

    await expect(service.charge(charge({ requestId: 'request-0003' }), ACTOR)).rejects.toThrow(new ConflictError('Trial class limit reached: 2 per person in this discipline'));
    expect(await repository.list()).toHaveLength(2);
  });

  it('counts the DNI after normalization, whatever the typing', async () => {
    const { service } = await contexts.create();
    await service.charge(charge({ dni: '30.123.456', requestId: 'request-0001' }), ACTOR);
    await service.charge(charge({ dni: '30 123 456', requestId: 'request-0002' }), ACTOR);
    await expect(service.charge(charge({ dni: '30123456', requestId: 'request-0003' }), ACTOR)).rejects.toBeInstanceOf(ConflictError);
  });

  it('uses the limit of the discipline', async () => {
    const { service } = await contexts.create({ disciplines: [{ ...basket, trialClassLimit: 1 }] });
    await service.charge(charge({ requestId: 'request-0001' }), ACTOR);
    await expect(service.charge(charge({ requestId: 'request-0002' }), ACTOR)).rejects.toThrow(/limit reached: 1 per person/);

    const wide = await contexts.create({ disciplines: [{ ...basket, trialClassLimit: 4 }] });
    for (const n of [1, 2, 3, 4]) await wide.service.charge(charge({ requestId: `request-000${n}` }), ACTOR);
    await expect(wide.service.charge(charge({ requestId: 'request-0005' }), ACTOR)).rejects.toThrow(/limit reached: 4 per person/);
  });

  it('does not count another person or another discipline', async () => {
    const { service } = await contexts.create({ disciplines: [basket, { ...basket, id: 'volley', name: 'Vóley' }] });
    await service.charge(charge({ requestId: 'request-0001' }), ACTOR);
    await service.charge(charge({ requestId: 'request-0002' }), ACTOR);

    await service.charge(charge({ dni: '11222333', requestId: 'request-0003' }), ACTOR);
    await service.charge(charge({ disciplineId: 'volley', requestId: 'request-0004' }), ACTOR);
  });

  it('does not count an annulled trial class, so the person may take another', async () => {
    const { service } = await contexts.create();
    const first = await service.charge(charge({ requestId: 'request-0001' }), ACTOR);
    await service.charge(charge({ requestId: 'request-0002' }), ACTOR);
    await service.annul(first.id, 'Cobro duplicado', 'user-head');

    expect(await service.charge(charge({ requestId: 'request-0003' }), ACTOR)).toMatchObject({ receiptNumber: 3 });
  });

  it('checks the limit and writes in the same step, so simultaneous requests cannot exceed it', async () => {
    const { service, repository } = await contexts.create();
    const results = await Promise.allSettled([1, 2, 3, 4, 5].map((n) => service.charge(charge({ requestId: `request-000${n}` }), ACTOR)));

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(2);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(3);
    expect(await repository.list()).toHaveLength(2);
  });
});

describe('idempotency', () => {
  it('returns the stored trial class for a repeated request id, writing and auditing nothing again', async () => {
    const entries: AuditRecordInput[] = [];
    const { service, repository } = await contexts.create({ audit: { record: async (entry) => void entries.push(entry) } });

    const first = await service.charge(charge(), ACTOR);
    const replay = await service.charge(charge({ dni: '30.123.456' }), ACTOR);

    expect(replay).toEqual(first);
    expect(await repository.list()).toHaveLength(1);
    expect(entries).toHaveLength(1);
  });

  it.each([
    ['dni', { dni: '11222333' }],
    ['first name', { firstName: 'Otra' }],
    ['last name', { lastName: 'Otra' }],
    ['discipline', { disciplineId: 'volley' }],
    ['method', { method: 'qr' }],
  ])('refuses a repeated request id with another %s', async (_field, override) => {
    const { service, repository } = await contexts.create({ disciplines: [basket, { ...basket, id: 'volley', name: 'Vóley' }] });
    await service.charge(charge(), ACTOR);

    await expect(service.charge(charge(override), ACTOR)).rejects.toThrow(new ConflictError('Request id was already used for a different trial class'));
    expect(await repository.list()).toHaveLength(1);
  });

  it('replays the original even when the limit was reached or the discipline was deactivated afterwards', async () => {
    const { service, disciplines } = await contexts.create({ disciplines: [{ ...basket, trialClassLimit: 1 }] });
    const first = await service.charge(charge(), ACTOR);
    disciplines[0]!.status = 'inactive';

    expect(await service.charge(charge(), ACTOR)).toEqual(first);
  });
});

describe('shared receipt series', () => {
  it('interleaves payments and trial classes without a gap or a repeated number', async () => {
    const { service, payments } = await contexts.create();
    const register = (period: string) => payments.service.register(MEMBER_ID, { concepts: [{ kind: 'socialFee', period }], method: 'cash' }, PAYMENT_ACTOR);

    const numbers = [
      (await service.charge(charge({ requestId: 'request-0001' }), ACTOR)).receiptNumber,
      (await register('2026-10')).receiptNumber,
      (await service.charge(charge({ dni: '11222333', requestId: 'request-0002' }), ACTOR)).receiptNumber,
      (await register('2026-09')).receiptNumber,
    ];

    expect(numbers).toEqual([1, 2, 3, 4]);
  });

  it('never repeats a number when payments and trial classes are written at the same time', async () => {
    const { service, payments, repository } = await contexts.create({ disciplines: [{ ...basket, trialClassLimit: 10 }] });
    const periods = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08'];

    await Promise.all([
      ...periods.map((period) => payments.service.register(MEMBER_ID, { concepts: [{ kind: 'socialFee', period }], method: 'cash' }, PAYMENT_ACTOR)),
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => service.charge(charge({ dni: `3000000${n}`, requestId: `request-000${n}` }), ACTOR)),
    ]);

    const numbers = [...(await payments.repository.list()), ...(await repository.list())].map((record) => record.receiptNumber).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 16 }, (_, index) => index + 1));
  });

  it('keeps numbering after an annulled trial class: its number is never reused', async () => {
    const { service } = await contexts.create();
    const first = await service.charge(charge({ requestId: 'request-0001' }), ACTOR);
    await service.annul(first.id, 'Error de carga', 'user-head');

    expect((await service.charge(charge({ requestId: 'request-0002' }), ACTOR)).receiptNumber).toBe(2);
  });

  it('keeps allocating after a failed charge', async () => {
    const { service } = await contexts.create();
    await expect(service.charge(charge({ disciplineId: 'missing' }), ACTOR)).rejects.toBeDefined();
    expect((await service.charge(charge(), ACTOR)).receiptNumber).toBe(1);
  });
});

describe('annul', () => {
  it('records the reason, the user and the instant, keeps the record and audits it without the reason', async () => {
    const entries: AuditRecordInput[] = [];
    const { service, repository } = await contexts.create({ audit: { record: async (entry) => void entries.push(entry) } });
    const created = await service.charge(charge(), ACTOR);

    const annulled = await service.annul(created.id, '  Cobro duplicado ', 'user-head');

    expect(annulled).toEqual({ ...created, annulment: { reason: 'Cobro duplicado', by: 'user-head', at: '2026-10-05T15:00:00.000Z' } });
    expect(await repository.list()).toEqual([annulled]);
    expect(entries.at(-1)).toEqual({ actorId: 'user-head', action: 'annul', entityType: 'trial_class', entityId: created.id });
    expect(JSON.stringify(entries)).not.toContain('Cobro duplicado');
  });

  it('refuses an unknown id, a blank or too long reason, and a second annulment', async () => {
    const { service } = await contexts.create();
    const created = await service.charge(charge(), ACTOR);

    await expect(service.annul('nope', 'Motivo', 'user-head')).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.annul(created.id, '   ', 'user-head')).rejects.toBeInstanceOf(ValidationError);
    await expect(service.annul(created.id, 'x'.repeat(501), 'user-head')).rejects.toBeInstanceOf(ValidationError);
    await service.annul(created.id, 'Motivo', 'user-head');
    await expect(service.annul(created.id, 'Otra vez', 'user-head')).rejects.toThrow(new ConflictError('Trial class is already annulled'));
  });
});

describe('list and getById', () => {
  async function seeded() {
    const context = await contexts.create({ disciplines: [basket, { ...basket, id: 'volley', name: 'Vóley' }] });
    const a = await context.service.charge(charge({ requestId: 'request-0001' }), ACTOR);
    const b = await context.service.charge(charge({ dni: '11222333', disciplineId: 'volley', requestId: 'request-0002' }), ACTOR);
    const c = await context.service.charge(charge({ requestId: 'request-0003' }), ACTOR);
    return { ...context, a, b, c };
  }

  it('lists newest first, annulled ones included', async () => {
    const { service, a, b, c } = await seeded();
    await service.annul(a.id, 'Motivo', 'user-head');
    expect((await service.list()).map((record) => record.id)).toEqual([c.id, b.id, a.id]);
    expect((await service.list()).at(-1)!.annulment).toBeDefined();
  });

  it('filters by DNI, normalized before matching, and by discipline, and combines both', async () => {
    const { service, a, b, c } = await seeded();
    expect((await service.list({ dni: '30.123.456' })).map((record) => record.id)).toEqual([c.id, a.id]);
    expect((await service.list({ disciplineId: 'volley' })).map((record) => record.id)).toEqual([b.id]);
    expect(await service.list({ dni: '30123456', disciplineId: 'volley' })).toEqual([]);
    expect((await service.list({ dni: '  ' })).map((record) => record.id)).toEqual([c.id, b.id, a.id]);
  });

  it('rejects a DNI filter that cannot be a DNI', async () => {
    const { service } = await seeded();
    await expect(service.list({ dni: '12' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('gets one by id and answers not found otherwise', async () => {
    const { service, a } = await seeded();
    expect(await service.getById(a.id)).toEqual(a);
    await expect(service.getById('nope')).rejects.toBeInstanceOf(NotFoundError);
  });
});
