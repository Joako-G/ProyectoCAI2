import { ApiError, request, sendJson } from '../../members/services/members-api';
import type { ChargeTrialClassRequest, TrialClass, TrialClassFilters } from '../types/trial-class';

// The HTTP plumbing and error contract are shared with the members client.
export { ApiError };

const BASE = '/api/payments/trial-classes';

/** The history, newest first; an empty filter is left out of the query. */
export function fetchTrialClasses({ dni, disciplineId }: TrialClassFilters, signal?: AbortSignal): Promise<TrialClass[]> {
  const params = new URLSearchParams();
  if (dni) params.set('dni', dni);
  if (disciplineId) params.set('disciplineId', disciplineId);
  const query = params.toString();
  return request<TrialClass[]>(query ? `${BASE}?${query}` : BASE, { signal });
}

/** Charges a trial class; the server prices it from the discipline and allocates the receipt number. */
export function chargeTrialClass(body: ChargeTrialClassRequest): Promise<TrialClass> {
  return request<TrialClass>(BASE, sendJson('POST', body));
}

export function annulTrialClass(id: string, reason: string): Promise<TrialClass> {
  return request<TrialClass>(`${BASE}/${encodeURIComponent(id)}/annul`, sendJson('POST', { reason }));
}

/** Where the browser downloads the receipt PDF of a trial class; the session cookie authorizes the request. */
export function trialClassReceiptPdfUrl(id: string): string {
  return `${BASE}/${encodeURIComponent(id)}/receipt.pdf`;
}
