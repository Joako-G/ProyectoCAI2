import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCashCountService } from '../../src/modules/cashcount/cashcount.service.js';
import { createJsonCashCountRepository } from '../../src/modules/cashcount/json-cashcount.repository.js';
import { combineIncomeSources, createTrialClassIncomeSource } from '../../src/modules/reports/income.source.js';
import { createReportService } from '../../src/modules/reports/report.service.js';
import type { IncomeEntry, IncomeSource } from '../../src/modules/reports/report.types.js';
import type { TrialClass } from '../../src/modules/trialclasses/trial-class.types.js';
import { noAudit } from '../audit/helpers.js';

const TODAY = new Date('2026-10-05T15:00:00Z');

function trialClass(overrides: Partial<TrialClass> = {}): TrialClass {
  return {
    id: 'trial-1',
    receiptNumber: 7,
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

const sourceOf = (trials: TrialClass[], payments: IncomeEntry[] = [payment()]) =>
  combineIncomeSources({ list: async () => payments }, createTrialClassIncomeSource({ list: async () => trials }));

describe('trial class income source', () => {
  it('turns a trial class into one trialClass income entry on its club date, with the payer instead of a member', async () => {
    const entries = await createTrialClassIncomeSource({ list: async () => [trialClass()] }).list();

    expect(entries).toEqual([
      {
        receiptNumber: 7,
        date: '2026-10-05',
        method: 'cash',
        concept: 'trialClass',
        period: '2026-10',
        disciplineId: 'basket',
        amount: 3000,
        annulled: false,
        payer: { fullName: 'Nora Díaz' },
      },
    ]);
    expect(entries[0]).not.toHaveProperty('memberId');
  });

  it('flags an annulled trial class instead of dropping it', async () => {
    const entries = await createTrialClassIncomeSource({
      list: async () => [trialClass({ annulment: { reason: 'Error', by: 'u', at: '2026-10-05T16:00:00.000Z' } })],
    }).list();

    expect(entries[0]).toMatchObject({ annulled: true });
  });

  it('combines sources without changing the payment entries', async () => {
    const entries = await sourceOf([trialClass()]).list();

    expect(entries).toHaveLength(2);
    expect(entries[0]).toEqual(payment());
  });
});

describe('revenue report with trial classes', () => {
  it('adds a cash trial class to the total, the cash method, its own concept and the receipts', async () => {
    const report = await reportsOver(sourceOf([trialClass()])).revenue({ granularity: 'daily', date: '2026-10-05' });

    expect(report.total).toBe(4000);
    expect(report.byMethod).toEqual([{ method: 'cash', total: 4000 }]);
    expect(report.byConcept).toEqual([
      { concept: 'socialFee', total: 1000 },
      { concept: 'trialClass', total: 3000 },
    ]);
    expect(report.byConcept.reduce((total, row) => total + row.total, 0)).toBe(report.total);
    expect(report.operationsByConcept).toContainEqual({ concept: 'trialClass', count: 1 });
    expect(report.receipts).toContainEqual({
      receiptNumber: 7,
      date: '2026-10-05',
      method: 'cash',
      total: 3000,
      concepts: ['trialClass'],
      payer: { fullName: 'Nora Díaz' },
    });
    expect(report.receipts.find((receipt) => receipt.receiptNumber === 7)).not.toHaveProperty('member');
    expect(report.issued).toEqual({ first: 1, last: 7, count: 2 });
  });

  it('adds nothing for an annulled trial class, which is listed apart like an annulled payment', async () => {
    const annulled = trialClass({ annulment: { reason: 'Error', by: 'u', at: '2026-10-05T16:00:00.000Z' } });
    const report = await reportsOver(sourceOf([annulled])).revenue({ granularity: 'daily', date: '2026-10-05' });

    expect(report.total).toBe(1000);
    expect(report.byConcept).toEqual([{ concept: 'socialFee', total: 1000 }]);
    expect(report.annulled).toEqual({ count: 1, total: 3000 });
  });

  it('counts a trial class on its own date only', async () => {
    const report = await reportsOver(sourceOf([trialClass({ date: '2026-10-06' })])).revenue({ granularity: 'daily', date: '2026-10-05' });

    expect(report.total).toBe(1000);
  });
});

describe('teacher settlement with trial classes', () => {
  const fee = payment({ concept: 'activityFee', disciplineId: 'basket', amount: 5000, period: '2026-10' });
  const settle = (trials: TrialClass[]) => reportsOver(sourceOf(trials, [fee])).disciplineSettlement({ period: '2026-10', disciplineId: 'basket' });

  it('adds up the trial classes of the discipline and month on their own line, apart from the fees', async () => {
    const settlement = await settle([
      trialClass({ id: 't1', receiptNumber: 7, date: '2026-10-01' }),
      trialClass({ id: 't2', receiptNumber: 8, date: '2026-10-31', amount: 4000, method: 'transfer' }),
    ]);

    expect(settlement).toMatchObject({
      trialClasses: { count: 2, total: 7000 },
      feeTotal: 5000,
      surchargeTotal: 0,
      students: [{ memberNumber: '0001', fullName: 'Lucía Pérez', period: '2026-10' }],
    });
  });

  it('leaves out annulled trial classes, other disciplines and other months', async () => {
    const settlement = await settle([
      trialClass({ id: 't1', receiptNumber: 7, annulment: { reason: 'Error', by: 'u', at: '2026-10-05T16:00:00.000Z' } }),
      trialClass({ id: 't2', receiptNumber: 8, disciplineId: 'judo' }),
      trialClass({ id: 't3', receiptNumber: 9, date: '2026-09-30' }),
      trialClass({ id: 't4', receiptNumber: 10, date: '2026-11-01' }),
    ]);

    expect(settlement.trialClasses).toEqual({ count: 0, total: 0 });
  });
});

describe('discipline income with trial classes', () => {
  it('leaves trial classes out', async () => {
    const reports = reportsOver(sourceOf([trialClass()], [payment({ concept: 'activityFee', disciplineId: 'basket', amount: 5000, period: '2026-10' })]));

    const income = await reports.disciplineIncome({ from: '2026-10', to: '2026-10' });
    expect(income.total).toBe(5000);
    expect(income.disciplines).toEqual([expect.objectContaining({ id: 'basket', total: 5000, fees: 5000, surcharges: 0 })]);
  });
});

describe('cash count with trial classes', () => {
  const cleanups: Array<() => Promise<void>> = [];
  afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
  });

  async function cashCountOver(income: IncomeSource) {
    const dir = await mkdtemp(join(tmpdir(), 'cashcount-trial-'));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    const repository = createJsonCashCountRepository(join(dir, 'cashcounts.json'));
    return createCashCountService({ audit: noAudit, repository, revenue: reportsOver(income), now: () => TODAY });
  }

  it('expects the cash of a trial class, so counting it is no shortage', async () => {
    const service = await cashCountOver(sourceOf([trialClass()]));

    const preview = await service.preview();
    expect(preview.expected.cash).toBe(4000);
    expect(preview.expected.byConcept).toContainEqual({ concept: 'trialClass', total: 3000 });

    const closed = await service.close({ countedCash: 4000 }, 'user-head');
    expect(closed.variance).toBe(0);
    expect(closed.expected.byConcept).toContainEqual({ concept: 'trialClass', total: 3000 });
  });

  it('reads a stored close whose concepts include the trial class', async () => {
    const service = await cashCountOver(sourceOf([trialClass()]));
    await service.close({ countedCash: 4000 }, 'user-head');

    await expect(service.preview()).resolves.toMatchObject({ closed: { expected: { total: 4000 } } });
  });
});
