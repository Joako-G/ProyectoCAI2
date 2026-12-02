import type { PadronRow } from '../types/padron';

export function buildPadronRow(overrides: Partial<PadronRow> = {}): PadronRow {
  return {
    memberId: 'member-1',
    memberNumber: '0001',
    firstName: 'Lucía',
    lastName: 'Ríos',
    dni: '30111222',
    disciplines: ['Básquet', 'Vóley'],
    memberSince: '2025-03-10',
    tenureMonths: 20,
    status: 'active',
    ...overrides,
  };
}
