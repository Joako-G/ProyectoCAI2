import { describe, expect, it } from 'vitest';
import { createCashCountService } from '../../src/modules/cashcount/cashcount.service.js';
import { createPgCashCountRepository } from '../../src/modules/cashcount/pg-cashcount.repository.js';
import { createReportService } from '../../src/modules/reports/report.service.js';
import type { IncomeEntry } from '../../src/modules/reports/report.types.js';
import { ConflictError, ValidationError } from '../../src/shared/errors.js';
import { noAudit } from '../audit/helpers.js';
import { resetTables, usePostgres } from '../helpers/postgres.js';

/** 2026-10-05 in the club time zone. */
const TODAY = new Date('2026-10-05T15:00:00Z');
const ACTOR = 'user-head';

const db = usePostgres();

function entry(overrides: Partial<IncomeEntry> = {}): IncomeEntry {
  return {
    receiptNumber: 1,
    date: '2026-10-05',
    method: 'cash',
    memberId: 'm1',
    concept: 'socialFee',
    period: '2026-10',
    amount: 1000,
    annulled: false,
    ...overrides,
  };
}

async function setup(entries: IncomeEntry[] = [entry({ amount: 1000 }), entry({ receiptNumber: 2, method: 'qr', amount: 500 })], now = () => TODAY) {
  const repository = createPgCashCountRepository(db.pool);
  const reports = createReportService({
    income: { list: async () => entries },
    standing: { upToDate: async () => new Set<string>() },
    members: { list: async () => [] },
    disciplines: { findByIds: async () => [] },
  });
  return { service: createCashCountService({ audit: noAudit, repository, revenue: reports, now }), repository };
}

describe('closing the day', () => {
  it('snapshots the expected totals of the day by method and concept, and the cash expected', async () => {
    const { service } = await setup([
      entry({ receiptNumber: 1, amount: 1000 }),
      entry({ receiptNumber: 1, concept: 'carnetReplacement', amount: 200 }),
      entry({ receiptNumber: 2, method: 'qr', amount: 500 }),
      entry({ receiptNumber: 3, date: '2026-10-04', amount: 9999 }),
    ]);

    const close = await service.close({ countedCash: 1200 }, ACTOR);

    expect(close.businessDate).toBe('2026-10-05');
    expect(close.expected).toEqual({
      total: 1700,
      cash: 1200,
      byMethod: [{ method: 'cash', total: 1200 }, { method: 'qr', total: 500 }],
      byConcept: [{ concept: 'socialFee', total: 1500 }, { concept: 'carnetReplacement', total: 200 }],
    });
  });

  it('leaves annulled payments out of what is expected', async () => {
    const { service } = await setup([entry({ amount: 1000 }), entry({ receiptNumber: 2, amount: 800, annulled: true })]);

    const close = await service.close({ countedCash: 1000 }, ACTOR);

    expect(close.expected.cash).toBe(1000);
    expect(close.variance).toBe(0);
  });

  it.each([
    [1000, 0],
    [900, -100],
    [1150, 150],
  ])('saves a count of %i with variance %i against 1000 expected cash, never blocking the close', async (counted, variance) => {
    const { service, repository } = await setup([entry({ amount: 1000 })]);

    const close = await service.close({ countedCash: counted }, ACTOR);

    expect(close).toMatchObject({ countedCash: counted, variance });
    expect(await repository.list()).toEqual([close]);
  });

  it('keeps the reason for a difference when given, trimmed, and omits it otherwise', async () => {
    // One close per day: the table is emptied between the three closes of the same day.
    const { service } = await setup([entry()]);
    expect((await service.close({ countedCash: 900, varianceNote: '  Vuelto mal dado  ' }, ACTOR)).varianceNote).toBe('Vuelto mal dado');

    await resetTables(db.pool, 'cash_counts');
    expect('varianceNote' in (await service.close({ countedCash: 900, varianceNote: '   ' }, ACTOR))).toBe(false);

    await resetTables(db.pool, 'cash_counts');
    expect('varianceNote' in (await service.close({ countedCash: 1000 }, ACTOR))).toBe(false);
  });

  it.each([[-1], [1.5], ['1000'], [Number.NaN], [undefined], [null], [Number.MAX_SAFE_INTEGER + 1], [10_000_000_000]])(
    'rejects a counted cash of %j and writes nothing',
    async (counted) => {
      const { service, repository } = await setup();

      await expect(service.close({ countedCash: counted as never }, ACTOR)).rejects.toBeInstanceOf(ValidationError);
      expect(await repository.list()).toEqual([]);
    },
  );

  it('rejects a note that is not text or is too long, and writes nothing', async () => {
    const { service, repository } = await setup();

    await expect(service.close({ countedCash: 1000, varianceNote: 5 as never }, ACTOR)).rejects.toBeInstanceOf(ValidationError);
    await expect(service.close({ countedCash: 1000, varianceNote: 'x'.repeat(501) }, ACTOR)).rejects.toBeInstanceOf(ValidationError);
    expect(await repository.list()).toEqual([]);
  });

  it('takes the date, the actor and the time from the server, ignoring what the caller sends', async () => {
    const { service } = await setup();
    const forged = { countedCash: 1000, businessDate: '2020-01-01', closedBy: 'someone-else', closedAt: '2020-01-01T00:00:00.000Z', variance: 999, expected: {} };

    const close = await service.close(forged as never, ACTOR);

    expect(close).toMatchObject({ businessDate: '2026-10-05', closedBy: ACTOR, closedAt: TODAY.toISOString(), variance: 0 });
    expect(close.expected.cash).toBe(1000);
  });

  it('refuses a second close of the same day and keeps the first untouched', async () => {
    const { service, repository } = await setup();
    const first = await service.close({ countedCash: 1000 }, ACTOR);

    await expect(service.close({ countedCash: 5 }, ACTOR)).rejects.toBeInstanceOf(ConflictError);
    expect(await repository.list()).toEqual([first]);
  });

  it('lets only one of two simultaneous closes of the same day through', async () => {
    const { service, repository } = await setup();

    const results = await Promise.allSettled([service.close({ countedCash: 1000 }, ACTOR), service.close({ countedCash: 1000 }, ACTOR)]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(ConflictError);
    expect(await repository.list()).toHaveLength(1);
  });

  it('closes a new day on its own, and lists the history newest first', async () => {
    let day = TODAY;
    const { service } = await setup([entry(), entry({ receiptNumber: 2, date: '2026-10-06' })], () => day);
    await service.close({ countedCash: 1000 }, ACTOR);
    day = new Date('2026-10-06T15:00:00Z');
    await service.close({ countedCash: 1000 }, ACTOR);

    expect((await service.history()).map((close) => close.businessDate)).toEqual(['2026-10-06', '2026-10-05']);
  });
});

describe('previewing the day', () => {
  it('shows what is expected today without writing anything', async () => {
    const { service, repository } = await setup();

    const preview = await service.preview();

    expect(preview).toMatchObject({ businessDate: '2026-10-05', expected: { total: 1500, cash: 1000 } });
    expect(preview.closed).toBeUndefined();
    expect(await repository.list()).toEqual([]);
  });

  it('includes the close once the day was closed', async () => {
    const { service } = await setup();
    const close = await service.close({ countedCash: 1000 }, ACTOR);

    expect((await service.preview()).closed).toEqual(close);
  });
});

describe('cash count storage', () => {
  it('reads nothing stored as no closes', async () => {
    const { repository } = await setup();

    expect(await repository.list()).toEqual([]);
  });

  it('refuses a stored close with a wrong shape, and keeps it', async () => {
    const { service, repository } = await setup();
    await db.pool.query(
      `INSERT INTO cash_counts (id, business_date, expected, counted_cash, variance, closed_by, closed_at)
       VALUES ('c1', '2026-10-04', '{"total": 1}'::jsonb, 0, 0, 'user-head', '2026-10-04T21:00:00Z')`,
    );

    await expect(repository.list()).rejects.toThrow(/Invalid cash counts/);
    await expect(service.history()).rejects.toThrow(/Invalid cash counts/);
    expect((await db.pool.query('SELECT 1 FROM cash_counts')).rowCount).toBe(1);
  });
});
