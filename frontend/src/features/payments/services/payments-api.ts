import { ApiError, request, sendJson } from '../../members/services/members-api';
import type { ActivityPause, Charge, MemberAccount, Payment, PreviewRequest, RegisterRequest } from '../types/payment';

// The HTTP plumbing and error contract are shared with the members client.
export { ApiError };

const BASE = '/api/payments';

const memberUrl = (memberId: string) => `${BASE}/members/${encodeURIComponent(memberId)}`;

export function fetchAccount(memberId: string, signal?: AbortSignal): Promise<MemberAccount> {
  return request<MemberAccount>(`${memberUrl(memberId)}/account`, { signal });
}

export function fetchHistory(memberId: string, signal?: AbortSignal): Promise<Payment[]> {
  return request<Payment[]>(memberUrl(memberId), { signal });
}

/** The server prices the concepts; nothing is written. */
export function previewCharge(body: PreviewRequest): Promise<Charge> {
  return request<Charge>(`${BASE}/preview`, sendJson('POST', body));
}

/** What a member who does not exist yet pays for the chosen disciplines; nothing is read or written. */
export function previewEnrollment(disciplineIds: string[], signal?: AbortSignal): Promise<Charge> {
  return request<Charge>(`${BASE}/enrollment-preview`, { ...sendJson('POST', { disciplineIds }), signal });
}

/** Registers a payment; the server recomputes every amount and allocates the receipt number. */
export function registerPayment(body: RegisterRequest): Promise<Payment> {
  return request<Payment>(BASE, sendJson('POST', body));
}

/** Marks the current month as without activity for one discipline: that month then owes the social fee only. */
export function markActivityPause(memberId: string, disciplineId: string): Promise<ActivityPause> {
  return request<ActivityPause>(`${memberUrl(memberId)}/activity-pauses`, sendJson('POST', { disciplineId }));
}

/** Undoes the current month's mark of a discipline. */
export function undoActivityPause(memberId: string, disciplineId: string): Promise<void> {
  return request<void>(`${memberUrl(memberId)}/activity-pauses/${encodeURIComponent(disciplineId)}`, { method: 'DELETE' });
}

/** Where the browser downloads the receipt PDF of a payment; the session cookie authorizes the request. */
export function receiptPdfUrl(paymentId: string): string {
  return `${BASE}/${encodeURIComponent(paymentId)}/receipt.pdf`;
}

export function annulPayment(id: string, reason: string): Promise<Payment> {
  return request<Payment>(`${BASE}/${encodeURIComponent(id)}/annul`, sendJson('POST', { reason }));
}
