import { request, sendJson } from '../../members/services/members-api';
import type { Period } from '../../payments/types/payment';
import type { Scholarship, ScholarshipGrantInput, ScholarshipRow, ScholarshipType, ScholarshipTypeInput } from '../types/scholarship';

const BASE = '/api/scholarships';
const typeUrl = (id: string, action = '') => `${BASE}/types/${encodeURIComponent(id)}${action}`;
const grantUrl = (id: string, action: string) => `${BASE}/${encodeURIComponent(id)}${action}`;

/** The kinds of scholarship: all of them for Configuración, or only the ones that can still be granted. */
export function fetchScholarshipTypes(status: 'all' | 'active', signal?: AbortSignal): Promise<ScholarshipType[]> {
  return request<ScholarshipType[]>(`${BASE}/types${status === 'all' ? '' : `?status=${status}`}`, { signal });
}

export function createScholarshipType(input: ScholarshipTypeInput): Promise<ScholarshipType> {
  return request<ScholarshipType>(`${BASE}/types`, sendJson('POST', input));
}

/** Changes the kind for later grants; the ones already given keep their terms. */
export function updateScholarshipType(id: string, input: ScholarshipTypeInput): Promise<ScholarshipType> {
  return request<ScholarshipType>(typeUrl(id), sendJson('PUT', input));
}

export function setScholarshipTypeActive(id: string, active: boolean): Promise<ScholarshipType> {
  return request<ScholarshipType>(typeUrl(id, active ? '/reactivate' : '/deactivate'), sendJson('POST'));
}

/** Every scholarship granted, or only the ones of a member. */
export function fetchScholarships(memberId?: string, signal?: AbortSignal): Promise<ScholarshipRow[]> {
  return request<ScholarshipRow[]>(memberId ? `${BASE}?memberId=${encodeURIComponent(memberId)}` : BASE, { signal });
}

export function grantScholarship(memberId: string, input: ScholarshipGrantInput): Promise<Scholarship> {
  return request<Scholarship>(BASE, sendJson('POST', { memberId, ...input }));
}

/** Makes `through` the last month covered; it can only be earlier than the current one. */
export function endScholarship(id: string, through: Period): Promise<Scholarship> {
  return request<Scholarship>(grantUrl(id, '/end'), sendJson('POST', { through }));
}

export function annulScholarship(id: string): Promise<Scholarship> {
  return request<Scholarship>(grantUrl(id, '/annul'), sendJson('POST'));
}
