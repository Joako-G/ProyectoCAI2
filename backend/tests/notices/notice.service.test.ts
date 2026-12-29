import { describe, expect, it, vi } from 'vitest';
import { createNoticeService, type NoticeMember, type NoticeServiceDeps } from '../../src/modules/notices/notice.service.js';
import { createWaMeSender } from '../../src/modules/notices/notice.sender.js';
import type { Membership } from '../../src/modules/memberships/membership.types.js';
import { DEFAULT_CLASS_PASS_RULE, DEFAULT_PRORATION_RULE, DEFAULT_SURCHARGE_TIERS, DEFAULT_TARIFF } from '../../src/modules/payments/pricing.js';
import type { Payment } from '../../src/modules/payments/payment.types.js';
import type { PricingConfig } from '../../src/modules/payments/pricing-config.types.js';
import { DEFAULT_DEREGISTRATION_THRESHOLD } from '../../src/modules/payments/standing.js';

/** 2026-11-01 in the club time zone: day 1 has no surcharge. */
const TODAY = new Date('2026-11-01T15:00:00Z');
const config: PricingConfig = {
  tariffs: [DEFAULT_TARIFF],
  surchargeTiers: [...DEFAULT_SURCHARGE_TIERS],
  prorationRule: DEFAULT_PRORATION_RULE,
  classPassRule: DEFAULT_CLASS_PASS_RULE,
  deregistrationThreshold: DEFAULT_DEREGISTRATION_THRESHOLD,
};

function member(id: string, overrides: Partial<NoticeMember> = {}): NoticeMember {
  return {
    id,
    memberNumber: `N-${id}`,
    firstName: id,
    lastName: 'Prueba',
    whatsapp: '3815550101',
    status: 'active',
    birthDate: '1990-01-01',
    ...overrides,
  };
}

function membership(memberId: string, startDate: string, endDate?: string): Membership {
  return {
    id: `${memberId}-${startDate}`,
    memberId,
    disciplineId: 'basket',
    startDate,
    status: endDate ? 'ended' : 'active',
    ...(endDate ? { endDate } : {}),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function paidNovember(memberId: string): Payment {
  return {
    id: `pay-${memberId}`,
    receiptNumber: 1,
    memberId,
    method: 'cash',
    paymentDate: '2026-11-01',
    lines: [
      { kind: 'socialFee', period: '2026-11', amount: 20000 },
      { kind: 'activityFee', period: '2026-11', disciplineId: 'basket', amount: 20000 },
    ],
    total: 40000,
    createdBy: 'user',
    createdAt: '2026-11-01T15:00:00.000Z',
  };
}

function setup(members: NoticeMember[], memberships: Membership[], payments: Payment[] = [], extra: Partial<NoticeServiceDeps> = {}) {
  const ports = {
    members: { list: vi.fn(async () => members) },
    memberships: { list: vi.fn(async () => memberships) },
    payments: { list: vi.fn(async () => payments) },
    pricing: { get: vi.fn(async () => config) },
  };
  const service = createNoticeService({ ...ports, disciplines: { findByIds: async () => [] }, sender: createWaMeSender(), now: () => TODAY, ...extra });
  return { service, ports };
}

describe('debtNotices', () => {
  it('lists debtors and deregistered members with standing, unpaid months and the total as of today', async () => {
    const { service } = setup(
      [member('debtor'), member('gone')],
      [membership('debtor', '2026-10-01'), membership('gone', '2026-06-01')],
    );
    const { asOf, rows } = await service.debtNotices();
    expect(asOf).toBe('2026-11-01');
    expect(rows).toEqual([
      expect.objectContaining({ memberId: 'debtor', memberNumber: 'N-debtor', name: 'debtor Prueba', standing: 'debtor', unpaidPeriodCount: 2, total: 80000 }),
      expect.objectContaining({ memberId: 'gone', standing: 'deregistered', unpaidPeriodCount: 6, total: 240000 }),
    ]);
  });

  it('prices every owed month at the tariff in force today when a tariff changed after the owed month', async () => {
    const raised = { ...DEFAULT_TARIFF, effectiveFrom: '2026-11', socialFee: 22000, activityFee: 25000 };
    const { service, ports } = setup([member('debtor')], [membership('debtor', '2026-09-01')]);
    ports.pricing.get.mockResolvedValue({ ...config, tariffs: [DEFAULT_TARIFF, raised] });
    const { rows } = await service.debtNotices();
    // September, October and November, each at the November tariff (22,000 + 25,000).
    expect(rows).toEqual([expect.objectContaining({ memberId: 'debtor', unpaidPeriodCount: 3, total: 141000 })]);
  });

  it('splits the owed months into due ones and the one not due yet', async () => {
    const { service } = setup(
      [member('debtor'), member('gone')],
      [membership('debtor', '2026-10-01'), membership('gone', '2026-06-01')],
    );
    const { rows } = await service.debtNotices();
    // October is due and November (today is the 1st) is not: two owed months, one of them due.
    expect(rows[0]).toMatchObject({ memberId: 'debtor', unpaidPeriodCount: 2, dueMonthCount: 1, upcoming: { period: '2026-11', dueDate: '2026-11-11' } });
    expect(rows[1]).toMatchObject({ memberId: 'gone', unpaidPeriodCount: 6, dueMonthCount: 5 });
  });

  it('leaves out a member whose only unpaid month is the current one, which is not due yet', async () => {
    const { service } = setup([member('new')], [membership('new', '2026-11-01')]);
    expect((await service.debtNotices()).rows).toEqual([]);
  });

  it('leaves out up-to-date members, members with no owed month and inactive members', async () => {
    const { service } = setup(
      [member('paid'), member('nothing'), member('out', { status: 'inactive' })],
      [membership('paid', '2026-11-01'), membership('out', '2026-01-01', '2026-05-31')],
      [paidNovember('paid')],
    );
    expect((await service.debtNotices()).rows).toEqual([]);
  });

  it('builds a wa.me link with the derived number and a message naming the member and the total', async () => {
    const { service } = setup([member('debtor', { whatsapp: '+54 9 381 555-0101' })], [membership('debtor', '2026-10-01')]);
    const [row] = (await service.debtNotices()).rows;
    expect(row).toMatchObject({ recipient: 'member', recipientName: 'debtor Prueba', numberIssue: false });
    const url = new URL(row!.link!);
    expect(url.origin + url.pathname).toBe('https://wa.me/5493815550101');
    const text = url.searchParams.get('text')!;
    expect(text).toContain('$ 80.000');
    expect(text).toContain('octubre de 2026');
  });

  it('sends a minor to the guardian contact', async () => {
    const child = member('kid', {
      birthDate: '2015-06-10',
      whatsapp: '3815550101',
      guardian: { name: 'Ana Prueba', contact: '1155552222' },
    });
    const { service } = setup([child], [membership('kid', '2026-10-01')]);
    const [row] = (await service.debtNotices()).rows;
    expect(row).toMatchObject({ recipient: 'guardian', recipientName: 'Ana Prueba', numberIssue: false });
    // The number shown is the guardian's, not the minor's own.
    expect(row!.recipientContact).toBe('1155552222');
    expect(row!.link).toContain('https://wa.me/5491155552222?text=');
    expect(new URL(row!.link!).searchParams.get('text')).toContain('Hola Ana Prueba');
  });

  it('keeps writing to the member once they are an adult, even if a guardian is still stored', async () => {
    const adult = member('grown', { birthDate: '2000-01-01', guardian: { name: 'Ana Prueba', contact: '1155552222' } });
    const { service } = setup([adult], [membership('grown', '2026-10-01')]);
    expect((await service.debtNotices()).rows[0]).toMatchObject({ recipient: 'member', recipientName: 'grown Prueba' });
  });

  it('flags a minor whose guardian contact is unusable instead of falling back to the member number', async () => {
    const child = member('kid', { birthDate: '2015-06-10', guardian: { name: 'Ana Prueba', contact: '12345' } });
    const { service } = setup([child], [membership('kid', '2026-10-01')]);
    expect((await service.debtNotices()).rows[0]).toMatchObject({ recipient: 'guardian', link: null, numberIssue: true });
  });

  it('writes to the member when a minor has no guardian stored', async () => {
    const child = member('kid', { birthDate: '2015-06-10' });
    const { service } = setup([child], [membership('kid', '2026-10-01')]);
    expect((await service.debtNotices()).rows[0]).toMatchObject({ recipient: 'member', numberIssue: false });
  });

  it('returns no link and flags the row when the number cannot be used', async () => {
    const { service } = setup([member('bad', { whatsapp: '12345' })], [membership('bad', '2026-10-01')]);
    expect((await service.debtNotices()).rows[0]).toMatchObject({ link: null, numberIssue: true, recipient: 'member' });
  });

  it('sorts by last name, first name and member number', async () => {
    const { service } = setup(
      [member('b', { lastName: 'Zeta' }), member('c', { lastName: 'Álvarez' }), member('a', { lastName: 'Zeta' })],
      ['a', 'b', 'c'].map((id) => membership(id, '2026-10-01')),
    );
    expect((await service.debtNotices()).rows.map((row) => row.memberId)).toEqual(['c', 'a', 'b']);
  });

  it('reads each source once per request, however many members there are', async () => {
    const ids = ['m1', 'm2', 'm3', 'm4'];
    const { service, ports } = setup(ids.map((id) => member(id)), ids.map((id) => membership(id, '2026-10-01')));
    await service.debtNotices();
    for (const port of Object.values(ports)) expect(Object.values(port)[0]).toHaveBeenCalledTimes(1);
  });
});

describe('dueSoonNotices', () => {
  /** Noon in the club time zone on a November day. */
  const on = (day: string) => ({ now: () => new Date(`2026-11-${day}T15:00:00Z`) });
  const owesNovember = membership('pending', '2026-11-01');
  const messageOf = (link: string) => new URL(link).searchParams.get('text')!;

  it('is closed before the last three days without surcharge, and says when it opens', async () => {
    const { service, ports } = setup([member('pending')], [owesNovember], [], on('07'));

    expect(await service.dueSoonNotices()).toEqual({ asOf: '2026-11-07', opensOn: '2026-11-08', dueDate: '2026-11-10', open: false, rows: [] });
    expect(ports.payments.list).not.toHaveBeenCalled();
  });

  it.each(['08', '10'])('lists who owes only the current month on day %s, with the total as of that day', async (day) => {
    const { service } = setup([member('pending')], [owesNovember], [], on(day));

    expect(await service.dueSoonNotices()).toMatchObject({
      open: true,
      dueDate: '2026-11-10',
      rows: [{ memberId: 'pending', memberNumber: 'N-pending', name: 'pending Prueba', total: 40000, recipient: 'member', numberIssue: false }],
    });
  });

  it('is closed once the due date has passed', async () => {
    const { service } = setup([member('pending')], [owesNovember], [], on('11'));

    expect(await service.dueSoonNotices()).toMatchObject({ open: false, rows: [] });
  });

  it('leaves out who paid the month, who owes an older month, the deregistered and the inactive', async () => {
    const record = { memberId: 'gone', deregisteredOn: '2026-10-11', frozenThrough: '2026-10', recordedAt: '2026-10-11T15:00:00.000Z', closedOn: null };
    const { service } = setup(
      [member('paid'), member('older'), member('gone'), member('out', { status: 'inactive' }), member('pending')],
      [membership('paid', '2026-11-01'), membership('older', '2026-10-01'), membership('gone', '2026-10-01'), membership('out', '2026-11-01'), owesNovember],
      [paidNovember('paid')],
      { ...on('09'), deregistrations: { list: async () => [record] } },
    );

    expect((await service.dueSoonNotices()).rows.map((row) => row.memberId)).toEqual(['pending']);
  });

  it('writes the month, the due date, the total and the surcharge warning in the message', async () => {
    const { service } = setup([member('pending')], [owesNovember], [], on('09'));

    const [row] = (await service.dueSoonNotices()).rows;

    expect(messageOf(row!.link!)).toBe(
      'Hola pending Prueba, le escribimos desde Club Atlético Independiente. La cuota de noviembre de 2026 vence el 10/11/2026. El importe es $ 40.000. Pasada esa fecha se aplica un recargo.',
    );
  });

  it('does not warn about a surcharge when only the social fee is owed', async () => {
    const paused = { id: 'p1', memberId: 'pending', disciplineId: 'basket', period: '2026-11', markedBy: 'user', markedAt: '2026-11-02T15:00:00.000Z' };
    const { service } = setup([member('pending')], [owesNovember], [], { ...on('09'), activityPauses: { list: async () => [paused] } });

    const [row] = (await service.dueSoonNotices()).rows;

    expect(row!.total).toBe(20000);
    expect(messageOf(row!.link!)).toContain('$ 20.000');
    expect(messageOf(row!.link!)).not.toContain('recargo');
  });

  it('writes to the guardian of a minor, naming the member', async () => {
    const minor = member('pending', { birthDate: '2015-05-05', guardian: { name: 'Ana Tutora', contact: '3815550202' } });
    const { service } = setup([minor], [owesNovember], [], on('09'));

    const [row] = (await service.dueSoonNotices()).rows;

    expect(row).toMatchObject({ recipient: 'guardian', recipientName: 'Ana Tutora', recipientContact: '3815550202' });
    expect(messageOf(row!.link!)).toContain('Hola Ana Tutora');
    expect(messageOf(row!.link!)).toContain('La cuota de noviembre de 2026 de pending Prueba vence el 10/11/2026.');
  });

  it('flags a number that cannot be used, without a link', async () => {
    const { service } = setup([member('pending', { whatsapp: '123' })], [owesNovember], [], on('09'));

    expect((await service.dueSoonNotices()).rows).toEqual([expect.objectContaining({ link: null, numberIssue: true })]);
  });

  it('moves the window with the configured surcharge tiers', async () => {
    const { service, ports } = setup([member('pending')], [owesNovember], [], on('01'));
    ports.pricing.get.mockResolvedValue({ ...config, surchargeTiers: [{ fromDay: 1, amount: 0 }, { fromDay: 4, amount: 3000 }] });

    expect(await service.dueSoonNotices()).toMatchObject({ opensOn: '2026-11-01', dueDate: '2026-11-03', open: true, rows: [{ memberId: 'pending' }] });
  });
});
