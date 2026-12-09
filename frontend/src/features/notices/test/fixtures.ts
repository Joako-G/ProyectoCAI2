import type { DebtNotice, DebtNoticeList, DueSoonList, DueSoonNotice } from '../types/notice';

export function buildNotice(overrides: Partial<DebtNotice> = {}): DebtNotice {
  return {
    memberId: 'member-1',
    memberNumber: '101',
    name: 'Lucía Prueba',
    standing: 'debtor',
    unpaidPeriodCount: 2,
    dueMonthCount: 2,
    upcoming: null,
    total: 80000,
    recipient: 'member',
    recipientName: 'Lucía Prueba',
    recipientContact: '3815550101',
    link: 'https://wa.me/5493815550101?text=Hola',
    numberIssue: false,
    ...overrides,
  };
}

export function buildNoticeList(rows: DebtNotice[] = [buildNotice()], asOf = '2026-11-01'): DebtNoticeList {
  return { asOf, rows };
}

export function buildDueSoonNotice(overrides: Partial<DueSoonNotice> = {}): DueSoonNotice {
  return {
    memberId: 'member-2',
    memberNumber: '102',
    name: 'Mateo Prueba',
    total: 40000,
    recipient: 'member',
    recipientName: 'Mateo Prueba',
    recipientContact: '3815550102',
    link: 'https://wa.me/5493815550102?text=Hola',
    numberIssue: false,
    ...overrides,
  };
}

export function buildDueSoonList(overrides: Partial<DueSoonList> = {}): DueSoonList {
  return { asOf: '2026-11-09', opensOn: '2026-11-08', dueDate: '2026-11-10', open: true, rows: [buildDueSoonNotice()], ...overrides };
}
