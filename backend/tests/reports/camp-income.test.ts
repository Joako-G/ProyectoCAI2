import { describe, expect, it } from 'vitest';
import type { CampCharge } from '../../src/modules/camp/camp-charge.types.js';
import { createCashCountService } from '../../src/modules/cashcount/cashcount.service.js';
import { createPgCashCountRepository } from '../../src/modules/cashcount/pg-cashcount.repository.js';
import { createCampIncomeSource } from '../../src/modules/reports/income.source.js';
import { createReportService } from '../../src/modules/reports/report.service.js';
import { noAudit } from '../audit/helpers.js';
import { usePostgres } from '../helpers/postgres.js';

const TODAY = new Date('2026-12-23T15:00:00Z');

function campCharge(overrides: Partial<CampCharge> = {}): CampCharge {
  return {
    id: 'charge-1',
    receiptNumber: 7,
    requestId: 'camp-request-1',
    enrollmentId: 'camp-1',
    childName: 'Mora Sintética',
    dni: '50111222',
    modality: 'fortnight',
    modalityName: 'Quincena',
    turno: 'morning',
    startsOn: '2027-01-04',
    endsOn: '2027-01-18',
    listPrice: 120_000,
    discount: 'cash',
    discountName: 'Pago en efectivo',
    discountAmount: 5_000,
    amount: 115_000,
    method: 'cash',
    date: '2026-12-23',
    createdBy: 'user-secretary',
    createdAt: TODAY.toISOString(),
    ...overrides,
  };
}

const reportsOver = (charges: CampCharge[]) =>
  createReportService({
    income: createCampIncomeSource({ list: async () => charges }),
    standing: { upToDate: async () => new Set<string>() },
    members: { list: async () => [] },
    disciplines: { findByIds: async (ids) => [{ id: 'basket', name: 'Básquet' }].filter((discipline) => ids.includes(discipline.id)) },
  });

const annulled = campCharge({ annulment: { reason: 'Error', by: 'u', at: TODAY.toISOString() } });

describe('camp income', () => {
  const db = usePostgres();

  it('turns a charge into one camp entry on its charge date, for the month the camp starts, with the child as payer', async () => {
    expect(await createCampIncomeSource({ list: async () => [campCharge()] }).list()).toEqual([
      { receiptNumber: 7, date: '2026-12-23', method: 'cash', concept: 'camp', period: '2027-01', amount: 115_000, annulled: false, payer: { fullName: 'Mora Sintética' } },
    ]);
  });

  it('counts it in the revenue report, and an annulled one adds nothing', async () => {
    const report = await reportsOver([campCharge()]).revenue({ granularity: 'daily', date: '2026-12-23' });
    expect(report.total).toBe(115_000);
    expect(report.byConcept).toEqual([{ concept: 'camp', total: 115_000 }]);
    expect(report.receipts).toEqual([expect.objectContaining({ concepts: ['camp'], payer: { fullName: 'Mora Sintética' } })]);

    const after = await reportsOver([annulled]).revenue({ granularity: 'daily', date: '2026-12-23' });
    expect(after.total).toBe(0);
    expect(after.annulled).toEqual({ count: 1, total: 115_000 });
  });

  it('is expected cash in the cash count, and the stored close reads back', async () => {
    const service = createCashCountService({ audit: noAudit, repository: createPgCashCountRepository(db.pool), revenue: reportsOver([campCharge()]), now: () => TODAY });
    const closed = await service.close({ countedCash: 115_000 }, 'user-head');
    expect(closed.variance).toBe(0);
    await expect(service.preview()).resolves.toMatchObject({ closed: { expected: { cash: 115_000, byConcept: [{ concept: 'camp', total: 115_000 }] } } });
  });

  it('is ignored by the teacher settlement', async () => {
    const settlement = await reportsOver([campCharge()]).disciplineSettlement({ period: '2027-01', disciplineId: 'basket' });
    expect(settlement).toMatchObject({ students: [], feeTotal: 0, surchargeTotal: 0, trialClasses: { count: 0, total: 0 } });
  });
});
