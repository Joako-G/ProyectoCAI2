import type { RentalAgreement, RentalCharge, RentalSpace, RentalTenant } from '../types/rental';

export function buildSpace(overrides: Partial<RentalSpace> = {}): RentalSpace {
  return { id: 'space-1', name: 'Buffet', active: true, createdAt: '2026-11-01T15:00:00.000Z', ...overrides };
}

export function buildTenant(overrides: Partial<RentalTenant> = {}): RentalTenant {
  return { id: 'tenant-1', name: 'Café del Club', contact: '1155550000', taxId: '30712345678', active: true, createdAt: '2026-11-01T15:00:00.000Z', ...overrides };
}

export function buildAgreement(overrides: Partial<RentalAgreement> = {}): RentalAgreement {
  return { id: 'agreement-1', tenantId: 'tenant-1', spaceId: 'space-1', monthlyAmount: 80000, active: true, createdAt: '2026-11-02T15:00:00.000Z', ...overrides };
}

/** A November 2026 rent of the buffet, paid in cash. */
export function buildRentalCharge(overrides: Partial<RentalCharge> = {}): RentalCharge {
  return {
    id: 'charge-1',
    receiptNumber: 12,
    requestId: 'request-0001',
    tenantId: 'tenant-1',
    tenantName: 'Café del Club',
    spaceId: 'space-1',
    spaceName: 'Buffet',
    agreementId: 'agreement-1',
    period: '2026-11',
    amount: 80000,
    method: 'cash',
    date: '2026-11-20',
    createdBy: 'user-1',
    createdAt: '2026-11-20T15:00:00.000Z',
    ...overrides,
  };
}
