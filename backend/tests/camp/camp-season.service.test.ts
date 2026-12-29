import { describe, expect, it } from 'vitest';
import type { CampSeason } from '../../src/modules/camp/camp-season.types.js';
import { createTestContext, SEASON } from './helpers.js';

const DEFAULT_SEASON = {
  startDate: '2026-12-14',
  endDate: '2027-02-28',
  rates: [
    { id: 'week', name: 'Semana', price: 70_000, unit: 'days', days: 7 },
    { id: 'fortnight', name: 'Quincena', price: 120_000, unit: 'days', days: 15 },
    { id: 'month', name: 'Mes completo', price: 220_000, unit: 'month' },
  ],
  discounts: [
    { id: 'member', name: 'Socio', kind: 'amount', value: 20_000, condition: 'member' },
    { id: 'agreement', name: 'Convenio Colegio de Arquitectos', kind: 'percent', value: 20, condition: 'none' },
    { id: 'cash', name: 'Pago en efectivo', kind: 'amount', value: 5_000, condition: 'cash' },
  ],
} satisfies CampSeason;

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
    await service.replace({ ...DEFAULT_SEASON, rates: DEFAULT_SEASON.rates.slice(1), endDate: '2027-02-26' }, 'user-secretary');
    expect(recorded).toEqual([
      { actorId: 'user-secretary', action: 'update', entityType: 'camp_season', entityId: 'camp_season', changedFields: ['endDate', 'rates'] },
    ]);
  });
});
