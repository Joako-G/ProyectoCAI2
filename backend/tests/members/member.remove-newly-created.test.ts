import { describe, expect, it } from 'vitest';
import { adultInput, createTestContext, storeMembers } from './helpers.js';

const ACTOR = 'user-secretary';

/**
 * The compensation of a failed enrollment collection. It exists for one caller and one moment, so these pin the
 * guard rather than the removal: what it must refuse matters more than what it removes.
 */
describe('removing a member a request has just created', () => {
  it('removes it, and only it', async () => {
    const { service, repository } = await createTestContext();
    const created = await service.create(adultInput, ACTOR);
    const other = await service.create({ ...adultInput, dni: '30.999.888' }, ACTOR);

    expect(await service.removeNewlyCreated(created, ACTOR)).toBe(true);
    expect((await repository.list()).map((member) => member.id)).toEqual([other.id]);
  });

  // The guard that keeps this from becoming a delete feature: a member someone has since edited has a life of its
  // own, and a stale compensation must not take it.
  it('refuses a member that was touched after it was created', async () => {
    const { service, repository } = await createTestContext();
    const created = await service.create(adultInput, ACTOR);
    await storeMembers(repository, [{ ...created, whatsapp: '1155559999', updatedAt: '2026-12-23T21:00:00.000Z' }]);

    expect(await service.removeNewlyCreated(created, ACTOR)).toBe(false);
    expect(await repository.list()).toHaveLength(1);
  });

  it('refuses a member whose stored row is a different creation', async () => {
    const { service, repository } = await createTestContext();
    const created = await service.create(adultInput, ACTOR);

    expect(await service.removeNewlyCreated({ ...created, createdAt: '2020-01-01T00:00:00.000Z' }, ACTOR)).toBe(false);
    expect(await repository.list()).toHaveLength(1);
  });

  it('answers false for a member that is not there, without throwing', async () => {
    const { service, repository } = await createTestContext();
    const created = await service.create(adultInput, ACTOR);
    await storeMembers(repository, []);

    expect(await service.removeNewlyCreated(created, ACTOR)).toBe(false);
  });
});
