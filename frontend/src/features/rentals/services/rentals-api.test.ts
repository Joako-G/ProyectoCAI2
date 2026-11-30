import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../members/test/fixtures';
import { buildAgreement, buildRentalCharge, buildSpace, buildTenant } from '../test/fixtures';
import {
  annulRentalCharge,
  chargeRental,
  createAgreement,
  createSpace,
  createTenant,
  deactivateTenant,
  fetchAgreements,
  fetchRentalCharges,
  fetchSpaces,
  fetchTenants,
  reactivateSpace,
  rentalReceiptPdfUrl,
  updateAgreement,
  updateTenant,
} from './rentals-api';

afterEach(() => vi.unstubAllGlobals());

function stubFetch(response: Response) {
  // A fresh clone per call: a Response body can be read only once.
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => response.clone());
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

describe('rentals api catalogs', () => {
  it('reads the three catalogs', async () => {
    const fetchMock = stubFetch(jsonResponse([buildSpace()]));
    expect(await fetchSpaces()).toEqual([buildSpace()]);
    await fetchTenants();
    await fetchAgreements();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/rentals/spaces', '/api/rentals/tenants', '/api/rentals/agreements']);
  });

  it('creates with POST and replaces a tenant whole with PUT', async () => {
    const created = stubFetch(jsonResponse(buildSpace(), 201));
    await createSpace({ name: 'Buffet' });
    expect(created).toHaveBeenCalledWith('/api/rentals/spaces', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name: 'Buffet' }) });

    const replaced = stubFetch(jsonResponse(buildTenant()));
    await updateTenant('t/1', { name: 'Café', contact: '1155550000' });
    expect(replaced).toHaveBeenCalledWith('/api/rentals/tenants/t%2F1', { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ name: 'Café', contact: '1155550000' }) });

    const tenant = stubFetch(jsonResponse(buildTenant(), 201));
    await createTenant({ name: 'Café' });
    expect(tenant).toHaveBeenCalledWith('/api/rentals/tenants', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name: 'Café' }) });
  });

  it('creates an agreement and edits only its amount', async () => {
    const created = stubFetch(jsonResponse(buildAgreement(), 201));
    await createAgreement({ tenantId: 'tenant-1', spaceId: 'space-1', monthlyAmount: 80000 });
    expect(created).toHaveBeenCalledWith('/api/rentals/agreements', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ tenantId: 'tenant-1', spaceId: 'space-1', monthlyAmount: 80000 }) });

    const updated = stubFetch(jsonResponse(buildAgreement()));
    await updateAgreement('agreement-1', 90000);
    expect(updated).toHaveBeenCalledWith('/api/rentals/agreements/agreement-1', { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ monthlyAmount: 90000 }) });
  });

  it('deactivates and reactivates with a body-less POST', async () => {
    const off = stubFetch(jsonResponse(buildTenant({ active: false })));
    await deactivateTenant('tenant-1');
    expect(off).toHaveBeenCalledWith('/api/rentals/tenants/tenant-1/deactivate', { method: 'POST' });

    const on = stubFetch(jsonResponse(buildSpace()));
    await reactivateSpace('space-1');
    expect(on).toHaveBeenCalledWith('/api/rentals/spaces/space-1/reactivate', { method: 'POST' });
  });
});

describe('rentals api charges', () => {
  it('lists with no query, or with only the filters that are set', async () => {
    const fetchMock = stubFetch(jsonResponse([buildRentalCharge()]));
    expect(await fetchRentalCharges({ tenantId: '', spaceId: '', period: '' })).toEqual([buildRentalCharge()]);
    await fetchRentalCharges({ tenantId: 'tenant-1', spaceId: '', period: '2026-11' });
    await fetchRentalCharges({ tenantId: 'tenant-1', spaceId: 'space-1', period: '2026-11' });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/rentals/charges',
      '/api/rentals/charges?tenantId=tenant-1&period=2026-11',
      '/api/rentals/charges?tenantId=tenant-1&spaceId=space-1&period=2026-11',
    ]);
  });

  it('charges with POST and the request id, and annuls with the reason, encoding the id', async () => {
    const body = { tenantId: 'tenant-1', spaceId: 'space-1', period: '2026-11', method: 'transfer' as const, transferReference: 'ABC', requestId: 'request-0001' };
    const charged = stubFetch(jsonResponse(buildRentalCharge(), 201));
    expect(await chargeRental(body)).toEqual(buildRentalCharge());
    expect(charged).toHaveBeenCalledWith('/api/rentals/charges', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });

    const annulled = stubFetch(jsonResponse(buildRentalCharge()));
    await annulRentalCharge('a/b', 'Cobro duplicado');
    expect(annulled).toHaveBeenCalledWith('/api/rentals/charges/a%2Fb/annul', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ reason: 'Cobro duplicado' }) });
  });

  it('builds the receipt PDF address', () => {
    expect(rentalReceiptPdfUrl('a/b')).toBe('/api/rentals/charges/a%2Fb/receipt.pdf');
  });
});
