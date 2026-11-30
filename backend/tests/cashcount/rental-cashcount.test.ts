import { afterEach, describe, expect, it } from 'vitest';
import { createRentalIncomeSource } from '../../src/modules/reports/income.source.js';
import type { RentalCharge } from '../../src/modules/rentals/rental.types.js';
import { incomeEntry, createTestContext } from './helpers.js';

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

function charge(overrides: Partial<RentalCharge> = {}): RentalCharge {
  return {
    id: 'rent-1', receiptNumber: 9, requestId: 'request-0001', tenantId: 'tenant-1', tenantName: 'Buffet Sol', spaceId: 'space-1', spaceName: 'Salón', agreementId: null,
    period: '2026-10', amount: 50000, method: 'cash', date: '2026-10-05', createdBy: 'user-secretary', createdAt: '2026-10-05T15:00:00.000Z', ...overrides,
  };
}

async function contextWith(charges: RentalCharge[]) {
  const context = await createTestContext([incomeEntry(), ...(await createRentalIncomeSource({ list: async () => charges }).list())]);
  cleanups.push(context.cleanup);
  return context.cashCount;
}

describe('cash count with rentals', () => {
  it('expects the cash of a cash rental, so counting it is no shortage', async () => {
    const service = await contextWith([charge()]);

    const preview = await service.preview();
    expect(preview.expected.cash).toBe(51000);
    expect(preview.expected.byConcept).toContainEqual({ concept: 'rental', total: 50000 });

    const closed = await service.close({ countedCash: 51000 }, 'user-head');
    expect(closed.variance).toBe(0);
    expect(closed.expected.byConcept).toContainEqual({ concept: 'rental', total: 50000 });
  });

  it('shows a transfer rental under Transferencia and Alquileres without changing the expected cash', async () => {
    const service = await contextWith([charge({ method: 'transfer' })]);

    const { expected } = await service.preview();

    expect(expected.cash).toBe(1000);
    expect(expected.total).toBe(51000);
    expect(expected.byMethod).toContainEqual({ method: 'transfer', total: 50000 });
    expect(expected.byConcept).toContainEqual({ concept: 'rental', total: 50000 });
    expect((await service.close({ countedCash: 1000 }, 'user-head')).variance).toBe(0);
  });

  it('does not expect the cash of an annulled rental', async () => {
    const service = await contextWith([charge({ annulment: { reason: 'Error', by: 'u', at: '2026-10-05T16:00:00.000Z' } })]);
    expect((await service.preview()).expected.cash).toBe(1000);
  });

  it('reads back a stored close whose concepts include the rental', async () => {
    const service = await contextWith([charge()]);
    await service.close({ countedCash: 51000 }, 'user-head');

    await expect(service.preview()).resolves.toMatchObject({ closed: { expected: { total: 51000, byConcept: expect.arrayContaining([{ concept: 'rental', total: 50000 }]) } } });
  });
});
