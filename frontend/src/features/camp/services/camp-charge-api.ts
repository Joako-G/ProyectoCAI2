import { request, sendJson } from '../../members/services/members-api';
import type { CampCharge, ChargeCampRequest } from '../types/charge';

const BASE = '/api/camp/charges';

/** Newest first, annulled ones included; all of them, or those of one enrollment. */
export function fetchCampCharges(enrollmentId?: string, signal?: AbortSignal): Promise<CampCharge[]> {
  const url = enrollmentId ? `${BASE}?${new URLSearchParams({ enrollmentId })}` : BASE;
  return request<CampCharge[]>(url, { signal });
}

/** The server prices the charge from the season and allocates the receipt number. */
export function chargeCamp(body: ChargeCampRequest): Promise<CampCharge> {
  return request<CampCharge>(BASE, sendJson('POST', body));
}

export function annulCampCharge(id: string, reason: string): Promise<CampCharge> {
  return request<CampCharge>(`${BASE}/${encodeURIComponent(id)}/annul`, sendJson('POST', { reason }));
}

/** Where the browser downloads the receipt PDF; the session cookie authorizes the request. */
export function campReceiptPdfUrl(id: string): string {
  return `${BASE}/${encodeURIComponent(id)}/receipt.pdf`;
}
