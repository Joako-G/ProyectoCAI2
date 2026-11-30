import { ApiError, request, sendJson } from '../../members/services/members-api';
import type {
  AgreementInput,
  ChargeRentalRequest,
  RentalAgreement,
  RentalCharge,
  RentalChargeFilters,
  RentalSpace,
  RentalTenant,
  TenantInput,
} from '../types/rental';

// The HTTP plumbing and error contract are shared with the members client.
export { ApiError };

const BASE = '/api/rentals';

const itemUrl = (collection: string, id: string, action = '') => `${BASE}/${collection}/${encodeURIComponent(id)}${action}`;

export const fetchSpaces = (signal?: AbortSignal) => request<RentalSpace[]>(`${BASE}/spaces`, { signal });
export const fetchTenants = (signal?: AbortSignal) => request<RentalTenant[]>(`${BASE}/tenants`, { signal });
export const fetchAgreements = (signal?: AbortSignal) => request<RentalAgreement[]>(`${BASE}/agreements`, { signal });

export const createSpace = (input: { name: string }) => request<RentalSpace>(`${BASE}/spaces`, sendJson('POST', input));
export const updateSpace = (id: string, input: { name: string }) => request<RentalSpace>(itemUrl('spaces', id), sendJson('PUT', input));
export const deactivateSpace = (id: string) => request<RentalSpace>(itemUrl('spaces', id, '/deactivate'), sendJson('POST'));
export const reactivateSpace = (id: string) => request<RentalSpace>(itemUrl('spaces', id, '/reactivate'), sendJson('POST'));

export const createTenant = (input: TenantInput) => request<RentalTenant>(`${BASE}/tenants`, sendJson('POST', input));
/** Replaces the whole record: a contact or tax id left out of `input` is cleared. */
export const updateTenant = (id: string, input: TenantInput) => request<RentalTenant>(itemUrl('tenants', id), sendJson('PUT', input));
export const deactivateTenant = (id: string) => request<RentalTenant>(itemUrl('tenants', id, '/deactivate'), sendJson('POST'));
export const reactivateTenant = (id: string) => request<RentalTenant>(itemUrl('tenants', id, '/reactivate'), sendJson('POST'));

export const createAgreement = (input: AgreementInput) => request<RentalAgreement>(`${BASE}/agreements`, sendJson('POST', input));
/** Only the amount of an agreement can change: another tenant or space is another agreement. */
export const updateAgreement = (id: string, monthlyAmount: number) => request<RentalAgreement>(itemUrl('agreements', id), sendJson('PUT', { monthlyAmount }));
export const deactivateAgreement = (id: string) => request<RentalAgreement>(itemUrl('agreements', id, '/deactivate'), sendJson('POST'));
export const reactivateAgreement = (id: string) => request<RentalAgreement>(itemUrl('agreements', id, '/reactivate'), sendJson('POST'));

/** The history, newest first; an empty filter is left out of the query. */
export function fetchRentalCharges({ tenantId, spaceId, period }: RentalChargeFilters, signal?: AbortSignal): Promise<RentalCharge[]> {
  const params = new URLSearchParams();
  if (tenantId) params.set('tenantId', tenantId);
  if (spaceId) params.set('spaceId', spaceId);
  if (period) params.set('period', period);
  const query = params.toString();
  return request<RentalCharge[]>(query ? `${BASE}/charges?${query}` : `${BASE}/charges`, { signal });
}

/** Charges a rent; the server names the records, defaults the amount, dates it and allocates the receipt number. */
export const chargeRental = (body: ChargeRentalRequest) => request<RentalCharge>(`${BASE}/charges`, sendJson('POST', body));

export const annulRentalCharge = (id: string, reason: string) => request<RentalCharge>(itemUrl('charges', id, '/annul'), sendJson('POST', { reason }));

/** Where the browser downloads the receipt PDF of a rental; the session cookie authorizes the request. */
export const rentalReceiptPdfUrl = (id: string) => itemUrl('charges', id, '/receipt.pdf');
