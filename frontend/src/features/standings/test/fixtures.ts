import type { DebtorList, DebtorRow, StandingChange } from '../types/standing';

export function buildDebtor(overrides: Partial<DebtorRow> = {}): DebtorRow {
  return {
    memberId: 'member-1',
    memberNumber: '101',
    name: 'Lucía Prueba',
    standing: 'debtor',
    since: '2026-10-11',
    dueMonths: 1,
    totalOwed: 40000,
    lastPayment: '2026-09-05',
    link: 'https://wa.me/5493815550101?text=Hola',
    recipient: 'member',
    recipientName: 'Lucía Prueba',
    numberIssue: false,
    ...overrides,
  };
}

export function buildDebtorList(rows: DebtorRow[] = [buildDebtor()], evaluatedAt: string | null = '2026-11-28T15:00:00.000Z'): DebtorList {
  return { evaluatedAt, rows };
}

export function buildChange(overrides: Partial<StandingChange> = {}): StandingChange {
  return { memberId: 'member-1', from: 'up_to_date', to: 'debtor', on: '2026-10-20', recordedAt: '2026-10-20T15:00:00.000Z', ...overrides };
}
