import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditRecorder } from '../../src/modules/audit/audit.service.js';
import { ConflictError, NotFoundError, ValidationError } from '../../src/shared/errors.js';
import { ACTOR, MEMBER_ID, TODAY, membership, trackContexts } from './payment.helpers.js';

const contexts = trackContexts();
afterEach(() => contexts.cleanup());

// Today is 2026-10-05. The member is in basket since September and in volley since October: both fees are owed in
// October, basket's alone in September. Social 20000 and each activity 20000 on the default tariff.
const MEMBERSHIPS = [membership('basket', '2026-09-01'), membership('volley', '2026-10-01')];

const social = (period: string) => ({ kind: 'socialFee' as const, period });
const activity = (period: string, disciplineId: string) => ({ kind: 'activityFee' as const, period, disciplineId });

async function setup(options: Parameters<typeof contexts.create>[0] = {}) {
  return contexts.create({ memberships: MEMBERSHIPS, ...options });
}

const octoberConcepts = async (service: Awaited<ReturnType<typeof setup>>['service']) =>
  (await service.account(MEMBER_ID)).owed.find((entry) => entry.period === '2026-10')?.concepts;

describe('marking a month without activity', () => {
  it('takes only that discipline\'s activity fee off the owed list and keeps the social fee and the other discipline', async () => {
    const { service } = await setup();
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR);
    expect(await octoberConcepts(service)).toEqual([social('2026-10'), activity('2026-10', 'volley')]);
    // September, a past month, still owes its basket fee.
    expect((await service.account(MEMBER_ID)).owed.find((entry) => entry.period === '2026-09')?.concepts).toEqual([social('2026-09'), activity('2026-09', 'basket')]);
  });

  it('stores the mark with who made it and when, for the current month of the club time zone', async () => {
    const { service, activityPauses } = await setup();
    const mark = await service.markActivityPause(MEMBER_ID, 'basket', ACTOR);
    expect(mark).toMatchObject({ memberId: MEMBER_ID, disciplineId: 'basket', period: '2026-10', markedBy: ACTOR, markedAt: TODAY.toISOString() });
    expect(await activityPauses.list()).toEqual([mark]);
  });

  it('exposes the current month\'s marks in the account', async () => {
    const { service } = await setup();
    expect((await service.account(MEMBER_ID)).activityPauses).toEqual([]);
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR);
    expect((await service.account(MEMBER_ID)).activityPauses).toEqual([{ disciplineId: 'basket', period: '2026-10', markedOn: '2026-10-05' }]);
  });

  it('prices the preview and the payment without the marked fee, and refuses to charge it', async () => {
    const { service } = await setup();
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR);
    const concepts = [social('2026-10'), activity('2026-10', 'volley')];
    expect((await service.preview(MEMBER_ID, concepts)).total).toBe(40_000);
    await expect(service.preview(MEMBER_ID, [social('2026-10'), activity('2026-10', 'basket')])).rejects.toBeInstanceOf(ValidationError);
    const payment = await service.register(MEMBER_ID, { concepts, method: 'cash', requestId: 'request-pause-1' }, ACTOR);
    expect(payment.total).toBe(40_000);
    expect(payment.lines.map((line) => `${line.kind}:${line.disciplineId ?? ''}`)).toEqual(['socialFee:', 'activityFee:volley']);
    await expect(service.register(MEMBER_ID, { concepts: [activity('2026-10', 'basket')], method: 'cash', requestId: 'request-pause-2' }, ACTOR)).rejects.toBeInstanceOf(ValidationError);
  });

  it('owes only the social fee when the only discipline is marked', async () => {
    const { service } = await setup({ memberships: [membership('basket', '2026-10-01')] });
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR);
    expect(await octoberConcepts(service)).toEqual([social('2026-10')]);
  });

  it('refuses a discipline the member is not in this month', async () => {
    const { service, activityPauses } = await setup({ memberships: [membership('basket', '2026-09-01', '2026-09-30')] });
    await expect(service.markActivityPause(MEMBER_ID, 'basket', ACTOR)).rejects.toBeInstanceOf(ConflictError);
    await expect(service.markActivityPause(MEMBER_ID, 'tennis', ACTOR)).rejects.toThrow(/no active membership/i);
    expect(await activityPauses.list()).toEqual([]);
  });

  it('refuses a month whose activity fee is already paid, but not when that payment was annulled', async () => {
    const { service } = await setup();
    const payment = await service.register(MEMBER_ID, { concepts: [social('2026-10'), activity('2026-10', 'basket')], method: 'cash', requestId: 'request-pause-3' }, ACTOR);
    await expect(service.markActivityPause(MEMBER_ID, 'basket', ACTOR)).rejects.toThrow(/already paid/i);
    // The other discipline is still unpaid.
    await expect(service.markActivityPause(MEMBER_ID, 'volley', ACTOR)).resolves.toMatchObject({ disciplineId: 'volley' });
    await service.annul(payment.id, 'Mistake', ACTOR);
    await expect(service.markActivityPause(MEMBER_ID, 'basket', ACTOR)).resolves.toMatchObject({ disciplineId: 'basket' });
  });

  it('refuses a mark that already exists', async () => {
    const { service } = await setup();
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR);
    await expect(service.markActivityPause(MEMBER_ID, 'basket', ACTOR)).rejects.toThrow(/already marked/i);
  });

  it('refuses a deregistered member, by an open record and by the history alone', async () => {
    const recorded = await setup({ memberships: [membership('basket', '2026-06-01'), membership('volley', '2026-10-01')], withDeregistrations: true });
    await recorded.deregistrations!.evaluate();
    expect(await recorded.deregistrations!.list()).toHaveLength(1);
    await expect(recorded.service.markActivityPause(MEMBER_ID, 'volley', ACTOR)).rejects.toThrow(/deregistered/i);

    // No record store at all: the standing derived from the unpaid months decides.
    const derived = await setup({ memberships: [membership('basket', '2026-06-01'), membership('volley', '2026-10-01')] });
    await expect(derived.service.markActivityPause(MEMBER_ID, 'volley', ACTOR)).rejects.toBeInstanceOf(ConflictError);
    await expect(derived.service.markActivityPause(MEMBER_ID, 'volley', ACTOR)).rejects.toThrow(/deregistered/i);
  });

  it('refuses an inactive member, an unknown member and a blank discipline', async () => {
    const inactive = await setup({ members: [{ id: MEMBER_ID, status: 'inactive', deactivation: { date: '2026-10-02' } }] });
    await expect(inactive.service.markActivityPause(MEMBER_ID, 'basket', ACTOR)).rejects.toBeInstanceOf(ConflictError);
    const { service } = await setup();
    await expect(service.markActivityPause('nobody', 'basket', ACTOR)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.markActivityPause(MEMBER_ID, '  ', ACTOR)).rejects.toBeInstanceOf(ValidationError);
    await expect(service.markActivityPause(MEMBER_ID, undefined as unknown as string, ACTOR)).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('undoing a month without activity', () => {
  it('restores the fee in the owed list, the preview and the payment', async () => {
    const { service, activityPauses } = await setup();
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR);
    await service.undoActivityPause(MEMBER_ID, 'basket', ACTOR);
    expect(await activityPauses.list()).toEqual([]);
    expect(await octoberConcepts(service)).toEqual([social('2026-10'), activity('2026-10', 'basket'), activity('2026-10', 'volley')]);
    expect((await service.account(MEMBER_ID)).activityPauses).toEqual([]);
    expect((await service.preview(MEMBER_ID, [activity('2026-10', 'basket')])).total).toBe(20_000);
  });

  it('undoes only the named discipline', async () => {
    const { service } = await setup();
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR);
    await service.markActivityPause(MEMBER_ID, 'volley', ACTOR);
    await service.undoActivityPause(MEMBER_ID, 'basket', ACTOR);
    expect((await service.account(MEMBER_ID)).activityPauses).toEqual([{ disciplineId: 'volley', period: '2026-10', markedOn: '2026-10-05' }]);
  });

  it('refuses when there is no mark to undo, and for an unknown member', async () => {
    const { service } = await setup();
    await expect(service.undoActivityPause(MEMBER_ID, 'basket', ACTOR)).rejects.toBeInstanceOf(ConflictError);
    await expect(service.undoActivityPause(MEMBER_ID, 'basket', ACTOR)).rejects.toThrow(/no mark/i);
    await expect(service.undoActivityPause('nobody', 'basket', ACTOR)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('month rollover', () => {
  it('lets a mark of last month stay in the past: the new month owes its activity fee again', async () => {
    let current = TODAY;
    const { service } = await setup({ now: () => current });
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR);
    // September is paid, so the member is not deregistered once November comes.
    await service.register(MEMBER_ID, { concepts: [social('2026-09'), activity('2026-09', 'basket')], method: 'cash', requestId: 'request-pause-4' }, ACTOR);
    current = new Date('2026-11-03T15:00:00Z');
    const account = await service.account(MEMBER_ID);
    expect(account.owed.find((entry) => entry.period === '2026-10')?.concepts).toEqual([social('2026-10'), activity('2026-10', 'volley')]);
    expect(account.owed.find((entry) => entry.period === '2026-11')?.concepts).toEqual([social('2026-11'), activity('2026-11', 'basket'), activity('2026-11', 'volley')]);
    // The old mark stays visible, so the screen can show it and undo it while October's fee is unpaid.
    expect(account.activityPauses).toEqual([{ disciplineId: 'basket', period: '2026-10', markedOn: '2026-10-05' }]);
    // Undoing without naming a period still means the running month, which has no mark of its own.
    await expect(service.undoActivityPause(MEMBER_ID, 'basket', ACTOR)).rejects.toBeInstanceOf(ConflictError);
    // The new month can be marked on its own.
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR);
    expect((await service.account(MEMBER_ID)).activityPauses).toEqual([
      { disciplineId: 'basket', period: '2026-10', markedOn: '2026-10-05' },
      { disciplineId: 'basket', period: '2026-11', markedOn: '2026-11-03' },
    ]);
  });
});

describe('audit of the marks', () => {
  function recorder() {
    const record = vi.fn<AuditRecorder['record']>(async () => undefined);
    return { record };
  }

  it('records the mark and the undo with the signed-in user, naming the member', async () => {
    const audit = recorder();
    const { service } = await setup({ audit });
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR);
    await service.undoActivityPause(MEMBER_ID, 'basket', 'user-head');
    expect(audit.record.mock.calls).toEqual([
      [{ actorId: ACTOR, action: 'create', entityType: 'activity_pause', entityId: MEMBER_ID }],
      [{ actorId: 'user-head', action: 'delete', entityType: 'activity_pause', entityId: MEMBER_ID }],
    ]);
  });

  it('records nothing for a refused call', async () => {
    const audit = recorder();
    const { service } = await setup({ audit });
    await expect(service.undoActivityPause(MEMBER_ID, 'basket', ACTOR)).rejects.toBeInstanceOf(ConflictError);
    await expect(service.markActivityPause(MEMBER_ID, 'tennis', ACTOR)).rejects.toBeInstanceOf(ConflictError);
    expect(audit.record).not.toHaveBeenCalled();
  });
});

// The secretary only learns of the absence when the member comes to pay, so a past month that is still owed can be
// marked too. Being owed is the whole window: a paid, future or unenrolled month is refused exactly as before.
describe('marking a past month without activity', () => {
  it('marks a past owed month and leaves only its social fee', async () => {
    const { service } = await setup();
    const mark = await service.markActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09');
    expect(mark).toMatchObject({ disciplineId: 'basket', period: '2026-09', markedBy: ACTOR });
    const account = await service.account(MEMBER_ID);
    expect(account.owed.find((entry) => entry.period === '2026-09')?.concepts).toEqual([social('2026-09')]);
    // The running month is untouched: it was never marked.
    expect(await octoberConcepts(service)).toEqual([social('2026-10'), activity('2026-10', 'basket'), activity('2026-10', 'volley')]);
  });

  it('omits the marked fee from the preview and refuses to charge it', async () => {
    const { service } = await setup();
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09');
    expect((await service.preview(MEMBER_ID, [social('2026-09')])).total).toBe(20_000);
    await expect(service.preview(MEMBER_ID, [activity('2026-09', 'basket')])).rejects.toBeInstanceOf(ValidationError);
  });

  it('exposes the marks of every period in the account, not only the running one', async () => {
    const { service } = await setup();
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09');
    await service.markActivityPause(MEMBER_ID, 'volley', ACTOR);
    expect((await service.account(MEMBER_ID)).activityPauses).toEqual([
      { disciplineId: 'basket', period: '2026-09', markedOn: '2026-10-05' },
      { disciplineId: 'volley', period: '2026-10', markedOn: '2026-10-05' },
    ]);
  });

  it('refuses a past month that is already paid, a future month and a month without membership', async () => {
    const { service, activityPauses } = await setup();
    await service.register(MEMBER_ID, { concepts: [social('2026-09'), activity('2026-09', 'basket')], method: 'cash', requestId: 'request-past-1' }, ACTOR);
    await expect(service.markActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09')).rejects.toThrow(/already paid/i);
    // November has not happened yet, so nothing is owed in it.
    await expect(service.markActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-11')).rejects.toBeInstanceOf(ConflictError);
    // Volley only starts in October, so September has no volley fee to waive.
    await expect(service.markActivityPause(MEMBER_ID, 'volley', ACTOR, '2026-09')).rejects.toBeInstanceOf(ConflictError);
    expect(await activityPauses.list()).toEqual([]);
  });

  it('refuses a period that is not a month', async () => {
    const { service } = await setup();
    await expect(service.markActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-13')).rejects.toBeInstanceOf(ValidationError);
    await expect(service.markActivityPause(MEMBER_ID, 'basket', ACTOR, 'septiembre')).rejects.toBeInstanceOf(ValidationError);
  });

  it('undoes a past mark while its fee is still unpaid, and restores the fee', async () => {
    const { service, activityPauses } = await setup();
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09');
    await service.undoActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09');
    expect(await activityPauses.list()).toEqual([]);
    expect((await service.account(MEMBER_ID)).owed.find((entry) => entry.period === '2026-09')?.concepts).toEqual([social('2026-09'), activity('2026-09', 'basket')]);
  });

  // Undoing resurrects the fee, so the window closes with the month: once nothing of it is owed the member has
  // settled and left, and an undo would hand them a debt they never saw. The day of the mark is the exception.
  it('refuses to undo a mark once the month is settled and the day of the mark has passed', async () => {
    let current = TODAY;
    const { service } = await setup({ now: () => current });
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09');
    // September is left owing its social fee alone; paying it closes the month.
    await service.register(MEMBER_ID, { concepts: [social('2026-09')], method: 'cash', requestId: 'request-settled-1' }, ACTOR);
    current = new Date('2026-10-06T15:00:00Z');
    await expect(service.undoActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09')).rejects.toBeInstanceOf(ConflictError);
    await expect(service.undoActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09')).rejects.toThrow(/not from today/i);
  });

  // The grace: a mark can settle its month on the spot, which would otherwise make a mis-click unfixable.
  it('still undoes a settled month on the day the mark was made', async () => {
    const { service, activityPauses } = await setup();
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09');
    await service.register(MEMBER_ID, { concepts: [social('2026-09')], method: 'cash', requestId: 'request-grace-1' }, ACTOR);
    await service.undoActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09');
    expect(await activityPauses.list()).toEqual([]);
    expect((await service.account(MEMBER_ID)).owed.find((entry) => entry.period === '2026-09')?.concepts).toEqual([activity('2026-09', 'basket')]);
  });

  it('tells the account which club day each mark was made on, so the screen can offer the same-day undo', async () => {
    const { service } = await setup();
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09');
    expect((await service.account(MEMBER_ID)).activityPauses).toEqual([{ disciplineId: 'basket', period: '2026-09', markedOn: '2026-10-05' }]);
  });

  it('still undoes a mark while something of that month is owed', async () => {
    const { service, activityPauses } = await setup();
    await service.markActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09');
    // September still owes its social fee, so the mark is a mistake the secretary can take back.
    await service.undoActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-09');
    expect(await activityPauses.list()).toEqual([]);
  });

  it('keeps refusing a deregistered member for a past month', async () => {
    const { service } = await setup({ memberships: [membership('basket', '2026-06-01'), membership('volley', '2026-10-01')] });
    await expect(service.markActivityPause(MEMBER_ID, 'basket', ACTOR, '2026-07')).rejects.toThrow(/deregistered/i);
  });
});
