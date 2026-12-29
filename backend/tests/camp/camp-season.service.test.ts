import { describe, expect, it } from 'vitest';
import { createTestContext, SEASON } from './helpers.js';

const DEFAULT_SEASON = {
  startDate: '2026-12-14',
  endDate: '2027-02-28',
  weekPrice: 70_000,
  fortnightPrice: 120_000,
  monthPrice: 220_000,
  memberDiscountAmount: 20_000,
  agreementDiscountPercent: 20,
  cashDiscountAmount: 5_000,
};

describe('camp season service', () => {
  it('answers the season and tariffs agreed with the club while nothing has been saved', async () => {
    const { service, recorded } = createTestContext();
    expect(await service.get()).toEqual(DEFAULT_SEASON);
    expect(recorded).toEqual([]);
  });

  it('stores the season and reads it back', async () => {
    const { service } = createTestContext();
    expect(await service.replace(SEASON, 'user-secretary')).toEqual(SEASON);
    expect(await service.get()).toEqual(SEASON);
  });

  it('audits the change with the names of the changed fields only', async () => {
    const { service, recorded } = createTestContext();
    await service.replace({ ...DEFAULT_SEASON, monthPrice: 230_000, endDate: '2027-02-26' }, 'user-secretary');
    expect(recorded).toEqual([
      { actorId: 'user-secretary', action: 'update', entityType: 'camp_season', entityId: 'camp_season', changedFields: ['endDate', 'monthPrice'] },
    ]);
  });
});
