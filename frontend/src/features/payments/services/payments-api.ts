import { ApiError, request, sendJson } from '../../members/services/members-api';
import type { ActivityPause, Charge, ClassSelection, EnrollmentPreview, MemberAccount, Payment, PreviewRequest, RegisterRequest } from '../types/payment';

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

/**
 * What a member who does not exist yet pays for the chosen disciplines: the month, or only `classes` of each when
 * they enroll by class. `scholarshipTypeId` is the scholarship they are about to get. Nothing is read or written.
 */
export function previewEnrollment(disciplineIds: string[], signal?: AbortSignal, classes?: ClassSelection[], scholarshipTypeId?: string): Promise<EnrollmentPreview> {
  return request<EnrollmentPreview>(`${BASE}/enrollment-preview`, { ...sendJson('POST', { disciplineIds, ...(classes ? { classes } : {}), ...(scholarshipTypeId ? { scholarshipTypeId } : {}) }), signal });
}

/** Registers a payment; the server recomputes every amount and allocates the receipt number. */
export function registerPayment(body: RegisterRequest): Promise<Payment> {
  return request<Payment>(BASE, sendJson('POST', body));
}

/**
 * Marks a month as without activity for one discipline: that month then owes the social fee only.
 * `period` is any month the fee is still owed in; left out, the server marks the current one.
 */
export function markActivityPause(memberId: string, disciplineId: string, period?: string): Promise<ActivityPause> {
  return request<ActivityPause>(`${memberUrl(memberId)}/activity-pauses`, sendJson('POST', { disciplineId, ...(period === undefined ? {} : { period }) }));
}

/** Undoes a discipline's mark; without `period` the server undoes the current month's. */
export function undoActivityPause(memberId: string, disciplineId: string, period?: string): Promise<void> {
  const query = period === undefined ? '' : `?period=${encodeURIComponent(period)}`;
  return request<void>(`${memberUrl(memberId)}/activity-pauses/${encodeURIComponent(disciplineId)}${query}`, { method: 'DELETE' });
}

/** Where the browser downloads the receipt PDF of a payment; the session cookie authorizes the request. */
export function receiptPdfUrl(paymentId: string): string {
  return `${BASE}/${encodeURIComponent(paymentId)}/receipt.pdf`;
}

export function annulPayment(id: string, reason: string): Promise<Payment> {
  return request<Payment>(`${BASE}/${encodeURIComponent(id)}/annul`, sendJson('POST', { reason }));
}
