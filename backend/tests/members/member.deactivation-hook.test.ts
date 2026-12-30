import { describe, expect, it, vi } from 'vitest';
import { createMemberService } from '../../src/modules/members/member.service.js';
import { noAudit } from '../audit/helpers.js';
import { fakeCategoryLookup, adultInput, createTestContext, fakeDisciplineLookup, TODAY } from './helpers.js';

async function setup(onMemberDeactivated: (memberId: string, actorId: string) => Promise<void>, onMemberReactivating?: (memberId: string, actorId: string, mistake: boolean) => Promise<void>) {
  const ctx = await createTestContext();
  const service = createMemberService({ categoryLookup: fakeCategoryLookup(),
    repository: ctx.repository,
    disciplineLookup: fakeDisciplineLookup(),
    audit: noAudit,
    now: () => TODAY,
    lifecycle: { onMemberDeactivated, ...(onMemberReactivating ? { onMemberReactivating } : {}) },
  });
  return { service, cleanup: ctx.cleanup };
}

describe('reactivate lifecycle hook', () => {
  it('says whether the deactivation was a mistake, and only for an inactive member', async () => {
    const hook = vi.fn(async () => undefined);
    const { service, cleanup } = await setup(async () => undefined, hook);
    try {
      const member = await service.create(adultInput, 'user-1');
      await expect(service.reactivate(member.id, 'user-2')).rejects.toThrow('already active');
      expect(hook).not.toHaveBeenCalled();
      await service.deactivate(member.id, 'Baja voluntaria', 'user-2');
      await service.reactivate(member.id, 'user-2');
      expect(hook).toHaveBeenLastCalledWith(member.id, 'user-2', false);
      await service.deactivate(member.id, 'Baja voluntaria', 'user-2');
      await service.reactivate(member.id, 'user-2', { mistake: true });
      expect(hook).toHaveBeenLastCalledWith(member.id, 'user-2', true);
    } finally {
      await cleanup();
    }
  });

  it('leaves the member inactive when the debt could not be settled', async () => {
    const { service, cleanup } = await setup(async () => undefined, async () => {
      throw new Error('database down');
    });
    try {
      const member = await service.create(adultInput, 'user-1');
      await service.deactivate(member.id, 'Baja voluntaria', 'user-2');
      await expect(service.reactivate(member.id, 'user-2')).rejects.toThrow('database down');
      expect((await service.getById(member.id)).status).toBe('inactive');
    } finally {
      await cleanup();
    }
  });
});

describe('deactivation by the daily check', () => {
  it('is dated the day it is given and made by the system, with the same consequences', async () => {
    const hook = vi.fn(async () => undefined);
    const { service, cleanup } = await setup(hook);
    try {
      const member = await service.create(adultInput, 'user-1');
      const deactivation = { date: '2026-09-11', reason: 'Falta de pago' };
      expect(await service.deactivateBySystem(member.id, deactivation)).toMatchObject({ status: 'inactive', deactivation });
      expect(hook).toHaveBeenCalledWith(member.id, 'system');
    } finally {
      await cleanup();
    }
  });
});

describe('deactivate lifecycle hook', () => {
  it('tells the lifecycle port which member was deactivated and by whom', async () => {
    const hook = vi.fn(async () => undefined);
    const { service, cleanup } = await setup(hook);
    try {
      const member = await service.create(adultInput, 'user-1');
      await service.deactivate(member.id, 'Baja voluntaria', 'user-2');
      expect(hook).toHaveBeenCalledWith(member.id, 'user-2');
    } finally {
      await cleanup();
    }
  });

  it('still deactivates, and logs, when the hook fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { service, cleanup } = await setup(async () => {
      throw new Error('faces down');
    });
    try {
      const member = await service.create(adultInput, 'user-1');
      const result = await service.deactivate(member.id, 'Baja voluntaria', 'user-2');
      expect(result.status).toBe('inactive');
      expect(error).toHaveBeenCalled();
    } finally {
      error.mockRestore();
      await cleanup();
    }
  });
});
