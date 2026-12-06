import { afterEach, describe, expect, it } from 'vitest';
import type { AuditRecorder } from '../../src/modules/audit/audit.service.js';
import { createDisciplineService } from '../../src/modules/disciplines/discipline.service.js';
import { ValidationError } from '../../src/shared/errors.js';
import { MAX_AMOUNT } from '../../src/shared/limits.js';
import { basketball, createTestContext, TODAY } from './helpers.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

async function setup() {
  const context = await createTestContext();
  cleanups.push(context.cleanup);
  const recorded: Array<Parameters<AuditRecorder['record']>[0]> = [];
  const audit: AuditRecorder = { record: async (entry) => void recorded.push(entry) };
  const service = createDisciplineService({ repository: context.repository, audit, now: () => TODAY });
  return { ...context, service, recorded };
}

async function fieldErrorsOf(promise: Promise<unknown>): Promise<Record<string, string>> {
  const error = await promise.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).fieldErrors;
}

describe('discipline trial class settings', () => {
  it('stores the price and the limit on create', async () => {
    const { service } = await setup();
    const created = await service.create({ ...basketball, trialClassPrice: 3500, trialClassLimit: 3 }, 'user-test');
    expect(created).toMatchObject({ trialClassPrice: 3500, trialClassLimit: 3 });
    expect(await service.getById(created.id)).toMatchObject({ trialClassPrice: 3500, trialClassLimit: 3 });
  });

  it('leaves the price unset and the limit at 2 when they are absent', async () => {
    const { service } = await setup();
    const created = await service.create(basketball, 'user-test');
    expect(created.trialClassLimit).toBe(2);
    expect(created).not.toHaveProperty('trialClassPrice');
  });

  it('treats a null price as not set', async () => {
    const { service } = await setup();
    const created = await service.create({ ...basketball, trialClassPrice: null } as never, 'user-test');
    expect(created).not.toHaveProperty('trialClassPrice');
  });

  it('accepts the bounds: a price of 1 and of the maximum, a limit of 1 and of 10', async () => {
    const { service } = await setup();
    expect(await service.create({ ...basketball, name: 'A', trialClassPrice: 1, trialClassLimit: 1 }, 'u')).toMatchObject({ trialClassPrice: 1, trialClassLimit: 1 });
    expect(await service.create({ ...basketball, name: 'B', trialClassPrice: MAX_AMOUNT, trialClassLimit: 10 }, 'u')).toMatchObject({ trialClassPrice: MAX_AMOUNT, trialClassLimit: 10 });
  });

  it.each([0, -5, 1.5, MAX_AMOUNT + 1, '3500', true, Number.NaN, {}])('rejects the price %j', async (price) => {
    const { service } = await setup();
    const errors = await fieldErrorsOf(service.create({ ...basketball, trialClassPrice: price } as never, 'user-test'));
    expect(Object.keys(errors)).toEqual(['trialClassPrice']);
  });

  it.each([0, -1, 11, 2.5, '2', null, true, Number.NaN])('rejects the limit %j', async (limit) => {
    const { service } = await setup();
    const errors = await fieldErrorsOf(service.create({ ...basketball, trialClassLimit: limit } as never, 'user-test'));
    expect(Object.keys(errors)).toEqual(['trialClassLimit']);
  });

  it('updates both fields and clears the price when the update has none', async () => {
    const { service } = await setup();
    const created = await service.create({ ...basketball, trialClassPrice: 3500 }, 'user-test');

    const changed = await service.update(created.id, { ...basketball, trialClassPrice: 4000, trialClassLimit: 4 }, 'user-test');
    expect(changed).toMatchObject({ trialClassPrice: 4000, trialClassLimit: 4 });

    const cleared = await service.update(created.id, { ...basketball, trialClassLimit: 4 }, 'user-test');
    expect(cleared).not.toHaveProperty('trialClassPrice');
    expect(cleared.trialClassLimit).toBe(4);
    expect(await service.getById(created.id)).not.toHaveProperty('trialClassPrice');
  });

  it('audits the changed trial class fields by name', async () => {
    const { service, recorded } = await setup();
    const created = await service.create({ ...basketball, trialClassPrice: 3500 }, 'user-test');
    await service.update(created.id, { ...basketball, trialClassPrice: 4000, trialClassLimit: 3 }, 'user-test');
    await service.update(created.id, { ...basketball, trialClassLimit: 3 }, 'user-test');

    const updates = recorded.filter((entry) => entry.action === 'update');
    expect(updates[0]!.changedFields).toEqual(['trialClassLimit', 'trialClassPrice']);
    expect(updates[1]!.changedFields).toEqual(['trialClassPrice']);
  });

  // A record saved before the settings existed is imported with the default limit and no price (importer tests).
  it('reads a stored record without a price as price not set', async () => {
    const { repository } = await setup();
    await repository.mutate(() => ({ disciplines: [{ id: 'a', name: 'Básquet', teachers: ['T'], leadTeacher: 'T', status: 'active', trialClassLimit: 2 }], result: null }));

    const [discipline] = await repository.list();
    expect(discipline).toMatchObject({ id: 'a', trialClassLimit: 2 });
    expect(discipline).not.toHaveProperty('trialClassPrice');
  });

  it('keeps the stored price and limit when a record has them', async () => {
    const { repository } = await setup();
    await repository.mutate(() => ({
      disciplines: [{ id: 'a', name: 'Básquet', teachers: ['T'], leadTeacher: 'T', status: 'active', trialClassPrice: 3000, trialClassLimit: 5 }],
      result: null,
    }));
    expect(await repository.list()).toMatchObject([{ trialClassPrice: 3000, trialClassLimit: 5 }]);
  });
});
