import { afterEach, describe, expect, it } from 'vitest';
import type { DebtNotice } from '../../src/modules/notices/notice.types.js';
import { createStandingService } from '../../src/modules/standings/standing.service.js';
import { basket, db, paid, person, setupStandings } from './standing.helpers.js';

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

async function setup(...args: Parameters<typeof setupStandings>) {
  const context = await setupStandings(...args);
  cleanups.push(context.cleanup);
  return context;
}

// What the scheduler does: deregistrations first, then the standings.
async function run(context: Awaited<ReturnType<typeof setup>>) {
  await context.deregistrations.evaluate();
  return context.service.evaluate();
}

describe('the standing evaluation', () => {
  it('stores a debtor since the due date of the oldest unpaid month (day 11)', async () => {
    const context = await setup([person('m1', '1')], [basket('m1', '2026-10-01')], [], '2026-11-05T15:00:00Z');
    await run(context);
    const { members } = await context.repository.read();
    expect(members.m1).toMatchObject({ standing: 'debtor', since: '2026-10-11', dueMonths: 1, lastPaymentOn: null });
  });

  it('does not make a debtor of a member who only owes the current month before it is due', async () => {
    const context = await setup([person('m1', '1')], [basket('m1', '2026-11-01')], [], '2026-11-05T15:00:00Z');
    await run(context);
    expect((await context.repository.read()).members.m1).toMatchObject({ standing: 'up_to_date', dueMonths: 0 });
  });

  it('stores a deregistered member since the date of the open deregistration record', async () => {
    const context = await setup([person('m1', '1')], [basket('m1', '2026-07-01')], [], '2026-11-28T15:00:00Z');
    await run(context);
    expect((await context.repository.read()).members.m1).toMatchObject({ standing: 'deregistered', since: '2026-08-11' });
  });

  it('keeps a deregistered member deregistered while the frozen debt is paid but the record is open', async () => {
    const context = await setup([person('m1', '1')], [basket('m1', '2026-07-01')], [], '2026-11-28T15:00:00Z');
    await run(context);
    context.state.payments = [paid('m1', '2026-11-28', ['2026-07', '2026-08'])];
    await run(context);
    expect((await context.repository.read()).members.m1).toMatchObject({ standing: 'deregistered', since: '2026-08-11' });
  });

  it('counts the due months and reads the last payment, ignoring annulled ones', async () => {
    const context = await setup(
      [person('m1', '1')],
      [basket('m1', '2026-07-01')],
      [paid('m1', '2026-07-05', ['2026-07']), paid('m1', '2026-08-04', ['2026-08']), paid('m1', '2026-09-03', ['2026-09'], true)],
      '2026-10-20T15:00:00Z',
    );
    await run(context);
    expect((await context.repository.read()).members.m1).toMatchObject({ standing: 'deregistered', dueMonths: 2, lastPaymentOn: '2026-08-04' });
  });

  it('appends each transition once: up to date, debtor, deregistered, re-registered', async () => {
    const context = await setup([person('m1', '1')], [basket('m1', '2026-10-01')], [], '2026-10-05T15:00:00Z');
    await run(context);

    context.state.now = new Date('2026-10-20T15:00:00Z');
    await run(context);

    context.state.now = new Date('2026-11-20T15:00:00Z');
    await run(context);

    // Re-registration: the old debt is paid, then the record is closed.
    context.state.payments = [paid('m1', '2026-11-21', ['2026-10', '2026-11'])];
    context.state.now = new Date('2026-11-21T15:00:00Z');
    await context.deregistrations.close('m1', '2026-11-21');
    await run(context);

    const { history, members } = await context.repository.read();
    expect(history.map(({ from, to, on }) => ({ from, to, on }))).toEqual([
      { from: null, to: 'up_to_date', on: '2026-10-05' },
      { from: 'up_to_date', to: 'debtor', on: '2026-10-20' },
      { from: 'debtor', to: 'deregistered', on: '2026-11-20' },
      { from: 'deregistered', to: 'up_to_date', on: '2026-11-21' },
    ]);
    expect(history.every((entry) => entry.memberId === 'm1' && typeof entry.recordedAt === 'string')).toBe(true);
    expect(members.m1).toMatchObject({ standing: 'up_to_date', since: '2026-11-21' });
  });

  it('is idempotent: a second run on the same day adds no history and reports no change', async () => {
    const context = await setup([person('m1', '1'), person('m2', '2')], [basket('m1', '2026-10-01'), basket('m2', '2026-11-01')], [], '2026-11-05T15:00:00Z');
    expect((await run(context)).changed).toBe(2);
    const before = (await context.repository.read()).history;
    const again = await run(context);
    expect(again.changed).toBe(0);
    expect((await context.repository.read()).history).toEqual(before);
  });

  it('keeps the up to date date as the day the member was first seen up to date', async () => {
    const context = await setup([person('m1', '1')], [basket('m1', '2026-11-01')], [], '2026-11-02T15:00:00Z');
    await run(context);
    context.state.now = new Date('2026-11-06T15:00:00Z');
    await run(context);
    expect((await context.repository.read()).members.m1).toMatchObject({ standing: 'up_to_date', since: '2026-11-02' });
  });

  it('moves the since date of a debtor who pays the oldest month, without a new history entry', async () => {
    const context = await setup([person('m1', '1')], [basket('m1', '2026-09-01')], [], '2026-10-20T15:00:00Z');
    context.state.pricing = { ...context.state.pricing, deregistrationThreshold: 3 };
    await run(context);
    expect((await context.repository.read()).members.m1).toMatchObject({ standing: 'debtor', since: '2026-09-11', dueMonths: 2 });
    context.state.payments = [paid('m1', '2026-10-21', ['2026-09'])];
    context.state.now = new Date('2026-10-21T15:00:00Z');
    await run(context);
    const { members, history } = await context.repository.read();
    expect(members.m1).toMatchObject({ standing: 'debtor', since: '2026-10-11', dueMonths: 1, lastPaymentOn: '2026-10-21' });
    expect(history.map((entry) => entry.to)).toEqual(['debtor']);
  });

  it('leaves inactive members out: no entry, no history, and a member who becomes inactive drops out', async () => {
    const context = await setup(
      [person('m1', '1'), person('gone', '2', { status: 'inactive', deactivation: { date: '2026-09-20' } })],
      [basket('m1', '2026-10-01'), basket('gone', '2026-07-01')],
      [],
      '2026-11-05T15:00:00Z',
    );
    await run(context);
    let data = await context.repository.read();
    expect(Object.keys(data.members)).toEqual(['m1']);
    expect(data.history.map((entry) => entry.memberId)).toEqual(['m1']);

    context.state.members = [person('m1', '1', { status: 'inactive', deactivation: { date: '2026-11-06' } })];
    await run(context);
    data = await context.repository.read();
    expect(data.members).toEqual({});
    expect(data.history).toHaveLength(1);
  });

  it('keeps the evaluation instant and returns it', async () => {
    const context = await setup([person('m1', '1')], [basket('m1', '2026-11-01')]);
    const result = await run(context);
    expect(result.evaluatedAt).toBe('2026-11-05T15:00:00.000Z');
    expect((await context.repository.read()).evaluatedAt).toBe('2026-11-05T15:00:00.000Z');
  });

  it('lists a member history newest first', async () => {
    const context = await setup([person('m1', '1')], [basket('m1', '2026-10-01')], [], '2026-10-05T15:00:00Z');
    await run(context);
    context.state.now = new Date('2026-10-20T15:00:00Z');
    await run(context);
    expect((await context.service.history('m1')).map(({ from, to }) => `${from}>${to}`)).toEqual(['up_to_date>debtor', 'null>up_to_date']);
    expect(await context.service.history('unknown')).toEqual([]);
  });
});

describe('the standings store', () => {
  it('reads nothing stored as empty', async () => {
    const context = await setup([], []);
    expect(await context.repository.read()).toEqual({ evaluatedAt: null, members: {}, history: [] });
  });

  it('refuses stored standings with a wrong shape on read and on evaluate, without overwriting them', async () => {
    const context = await setup([person('m1', '1')], [basket('m1', '2026-10-01')]);
    await db.pool.query("INSERT INTO member_standings (member_id, standing, since, due_months) VALUES ('m1', 'debtor', '2026-10-01', 1)");
    await db.pool.query('ALTER TABLE standing_history DROP CONSTRAINT standing_history_to_standing_check');
    await db.pool.query("INSERT INTO standing_history (member_id, to_standing, changed_on, recorded_at) VALUES ('m1', 'late', '2026-10-01', now())");
    await expect(context.repository.read()).rejects.toThrow(/Invalid standings/);
    await expect(run(context)).rejects.toThrow(/Invalid standings/);
    expect((await db.pool.query("SELECT standing FROM member_standings WHERE member_id = 'm1'")).rows).toEqual([{ standing: 'debtor' }]);
    expect((await db.pool.query('SELECT 1 FROM standing_history')).rowCount).toBe(1);
  });
});

describe('the debtors list', () => {
  const notice = (memberId: string, total: number, link: string | null): DebtNotice => ({
    memberId, memberNumber: '0', name: 'x', standing: 'debtor', unpaidPeriodCount: 1, dueMonthCount: 1, upcoming: null, total, recipient: 'member', recipientName: 'Tutor', recipientContact: '1', link, numberIssue: link === null,
  });

  async function debtorsContext() {
    const members = [person('a', '1'), person('b', '2'), person('c', '3'), person('d', '4'), person('x', '5', { status: 'inactive', deactivation: { date: '2026-09-01' } })];
    const memberships = members.map((member) => basket(member.id, '2026-07-01'));
    const payments = [paid('a', '2026-09-05', ['2026-07', '2026-08', '2026-09']), paid('b', '2026-08-04', ['2026-07', '2026-08']), paid('c', '2026-10-05', ['2026-07', '2026-08', '2026-09', '2026-10'])];
    const context = await setup(members, memberships, payments, '2026-11-28T15:00:00Z');
    const rows = [notice('a', 80000, 'https://wa.me/1?text=a'), notice('b', 120000, null), notice('c', 40000, null)];
    const withNotices = createStandingService({
      repository: context.repository,
      members: { list: async () => context.state.members },
      memberships: { list: async () => context.state.memberships },
      payments: { list: async () => context.state.payments },
      pricing: { get: async () => context.state.pricing },
      deregistrations: context.deregistrations,
      notices: { debtNotices: async () => ({ asOf: '2026-11-28', rows }) },
      now: () => context.state.now,
    });
    await context.deregistrations.evaluate();
    await withNotices.evaluate();
    return { ...context, service: withNotices, noticeRows: rows };
  }

  it('hides a debtor who has paid since the last run, but keeps a deregistered member listed', async () => {
    const context = await debtorsContext();
    // c (debtor) and a (deregistered) pay everything after the run: the live debt notices no longer list them.
    context.noticeRows.splice(0, context.noticeRows.length, ...context.noticeRows.filter((row) => row.memberId !== 'c' && row.memberId !== 'a'));
    const shown = (await context.service.debtors()).rows.map((row) => row.memberNumber);
    expect(shown).not.toContain('3');
    expect(shown).toContain('1');
  });

  it('lists debtors and deregistered members with the decided columns, deregistered first, then by since', async () => {
    const context = await debtorsContext();
    const { evaluatedAt, rows } = await context.service.debtors();
    expect(evaluatedAt).toBe('2026-11-28T15:00:00.000Z');
    // a owes Oct and Nov; b owes Sep, Oct and Nov; c owes Nov only; d never paid.
    expect(rows.map((row) => [row.memberNumber, row.standing])).toEqual([
      ['4', 'deregistered'],
      ['2', 'deregistered'],
      ['1', 'deregistered'],
      ['3', 'debtor'],
    ]);
    const first = rows.find((row) => row.memberNumber === '1')!;
    expect(first).toMatchObject({ memberId: 'a', name: 'Nombre1 Apellido1', since: '2026-11-11', dueMonths: 2, totalOwed: 80000, lastPayment: '2026-09-05', link: 'https://wa.me/1?text=a', recipient: 'member', recipientName: 'Tutor' });
    const never = rows.find((row) => row.memberNumber === '4')!;
    expect(never).toMatchObject({ lastPayment: null, totalOwed: 0, link: null, recipient: null });
  });

  it('shows nobody who is up to date or inactive, and drops a member deactivated since the last run', async () => {
    const context = await debtorsContext();
    expect((await context.service.debtors()).rows.map((row) => row.memberNumber)).not.toContain('5');
    context.state.members = context.state.members.map((member) => (member.id === 'd' ? { ...member, status: 'inactive' as const, deactivation: { date: '2026-11-29' } } : member));
    expect((await context.service.debtors()).rows.map((row) => row.memberNumber)).not.toContain('4');
  });
});
