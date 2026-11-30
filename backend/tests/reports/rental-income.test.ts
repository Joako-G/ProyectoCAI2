import { describe, expect, it } from 'vitest';
import { combineIncomeSources, createRentalIncomeSource, createTrialClassIncomeSource } from '../../src/modules/reports/income.source.js';
import { createReportService } from '../../src/modules/reports/report.service.js';
import type { IncomeEntry, IncomeSource } from '../../src/modules/reports/report.types.js';
import type { RentalCharge } from '../../src/modules/rentals/rental.types.js';

function charge(overrides: Partial<RentalCharge> = {}): RentalCharge {
  return {
    id: 'rent-1',
    receiptNumber: 9,
    requestId: 'request-0001',
    tenantId: 'tenant-1',
    tenantName: 'Buffet Sol',
    spaceId: 'space-1',
    spaceName: 'Salón',
    agreementId: 'agreement-1',
    period: '2026-11',
    amount: 50000,
    method: 'transfer',
    transferReference: 'Op 98765',
    transferDate: '2026-10-04',
    date: '2026-10-05',
    createdBy: 'user-secretary',
    createdAt: '2026-10-05T15:00:00.000Z',
    ...overrides,
  };
}

function payment(overrides: Partial<IncomeEntry> = {}): IncomeEntry {
  return { receiptNumber: 1, date: '2026-10-05', method: 'cash', memberId: 'm1', concept: 'socialFee', period: '2026-10', amount: 1000, annulled: false, ...overrides };
}

const MEMBERS = [{ id: 'm1', memberNumber: '0001', firstName: 'Lucía', lastName: 'Pérez' }];

function reportsOver(income: IncomeSource) {
  return createReportService({
    income,
    standing: { upToDate: async () => new Set(['m1']) },
    members: { list: async () => MEMBERS },
    disciplines: { findByIds: async (ids) => [{ id: 'basket', name: 'Básquet' }].filter((discipline) => ids.includes(discipline.id)) },
  });
}

const sourceOf = (charges: RentalCharge[], payments: IncomeEntry[] = [payment()]) =>
  combineIncomeSources({ list: async () => payments }, createRentalIncomeSource({ list: async () => charges }));

describe('rental income source', () => {
  it('turns a charge into one rental income entry on its club date, for the rented month, with the tenant as the payer', async () => {
    const entries = await createRentalIncomeSource({ list: async () => [charge()] }).list();

    expect(entries).toEqual([
      {
        receiptNumber: 9,
        date: '2026-10-05',
        method: 'transfer',
        concept: 'rental',
        period: '2026-11',
        amount: 50000,
        annulled: false,
        payer: { fullName: 'Buffet Sol' },
      },
    ]);
    expect(entries[0]).not.toHaveProperty('memberId');
    expect(entries[0]).not.toHaveProperty('disciplineId');
    // The bank reference and the tax id never go into a report.
    expect(JSON.stringify(entries)).not.toContain('98765');
  });

  it('flags an annulled charge instead of dropping it', async () => {
    const entries = await createRentalIncomeSource({
      list: async () => [charge({ annulment: { reason: 'Error', by: 'u', at: '2026-10-05T16:00:00.000Z' } })],
    }).list();

    expect(entries[0]).toMatchObject({ annulled: true });
  });

  it('combines with the trial class source without changing either', async () => {
    const entries = await combineIncomeSources(
      { list: async () => [payment()] },
      createTrialClassIncomeSource({ list: async () => [] }),
      createRentalIncomeSource({ list: async () => [charge()] }),
    ).list();

    expect(entries.map((entry) => entry.concept)).toEqual(['socialFee', 'rental']);
  });
});

describe('revenue report with rentals', () => {
  it('adds a rental to the total, its method, its own concept and the receipts, and the concept rows still add up', async () => {
    const report = await reportsOver(sourceOf([charge({ method: 'cash' })])).revenue({ granularity: 'daily', date: '2026-10-05' });

    expect(report.total).toBe(51000);
    expect(report.byMethod).toEqual([{ method: 'cash', total: 51000 }]);
    expect(report.byConcept).toEqual([
      { concept: 'socialFee', total: 1000 },
      { concept: 'rental', total: 50000 },
    ]);
    expect(report.byConcept.reduce((total, row) => total + row.total, 0)).toBe(report.total);
    expect(report.operationsByConcept).toContainEqual({ concept: 'rental', count: 1 });
    expect(report.receipts).toContainEqual({ receiptNumber: 9, date: '2026-10-05', method: 'cash', total: 50000, concepts: ['rental'], payer: { fullName: 'Buffet Sol' } });
    expect(report.receipts.find((receipt) => receipt.receiptNumber === 9)).not.toHaveProperty('member');
    expect(report.issued).toEqual({ first: 1, last: 9, count: 2 });
  });

  it('counts a transfer rental under Transferencia', async () => {
    const report = await reportsOver(sourceOf([charge()])).revenue({ granularity: 'daily', date: '2026-10-05' });

    expect(report.byMethod).toEqual([
      { method: 'cash', total: 1000 },
      { method: 'transfer', total: 50000 },
    ]);
  });

  it('counts a rental on the day it was charged, not in the month it is for', async () => {
    const reports = reportsOver(sourceOf([charge()]));

    expect((await reports.revenue({ granularity: 'daily', date: '2026-10-05' })).total).toBe(51000);
    expect((await reports.revenue({ granularity: 'monthly', date: '2026-11-10' })).total).toBe(0);
  });

  it('adds nothing for an annulled rental, which is listed apart like an annulled payment', async () => {
    const annulled = charge({ annulment: { reason: 'Error', by: 'u', at: '2026-10-05T16:00:00.000Z' } });
    const report = await reportsOver(sourceOf([annulled])).revenue({ granularity: 'daily', date: '2026-10-05' });

    expect(report.total).toBe(1000);
    expect(report.byConcept).toEqual([{ concept: 'socialFee', total: 1000 }]);
    expect(report.annulled).toEqual({ count: 1, total: 50000 });
  });
});

describe('teacher settlement and discipline income', () => {
  it('ignore rentals: the money of a space never goes to a teacher', async () => {
    const reports = reportsOver(sourceOf([charge({ method: 'cash' })], [payment({ concept: 'activityFee', disciplineId: 'basket', amount: 5000, period: '2026-10' })]));

    const settlement = await reports.disciplineSettlement({ period: '2026-10', disciplineId: 'basket' });
    expect(settlement).toMatchObject({ feeTotal: 5000, surchargeTotal: 0 });
    expect(settlement.students).toHaveLength(1);

    const income = await reports.disciplineIncome({ from: '2026-10', to: '2026-11' });
    expect(income.total).toBe(5000);
    expect(income.disciplines).toEqual([expect.objectContaining({ id: 'basket', total: 5000 })]);
  });
});
