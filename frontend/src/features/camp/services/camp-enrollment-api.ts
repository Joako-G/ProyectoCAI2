import { ApiError, request, sendJson } from '../../members/services/members-api';
import type { CampEnrollment, CampEnrollmentFilters, CampEnrollmentInput, NewCampEnrollmentInput } from '../types/enrollment';
import type { CampMedicalInput, CampMedicalRecord } from '../types/medical';

const BASE = '/api/camp/enrollments';

const enrollmentUrl = (id: string) => `${BASE}/${encodeURIComponent(id)}`;

/** Ordered by last and first name; an empty filter is left out of the query. */
export function fetchCampEnrollments(filters: CampEnrollmentFilters, signal?: AbortSignal): Promise<CampEnrollment[]> {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) if (value) params.set(name, value);
  const query = params.toString();
  return request<CampEnrollment[]>(query ? `${BASE}?${query}` : BASE, { signal });
}

export function getCampEnrollment(id: string, signal?: AbortSignal): Promise<CampEnrollment> {
  return request<CampEnrollment>(enrollmentUrl(id), { signal });
}

export function createCampEnrollment(input: NewCampEnrollmentInput): Promise<CampEnrollment> {
  return request<CampEnrollment>(BASE, sendJson('POST', input));
}

export function updateCampEnrollment(id: string, input: CampEnrollmentInput): Promise<CampEnrollment> {
  return request<CampEnrollment>(enrollmentUrl(id), sendJson('PUT', input));
}

/** `undefined` while the child has no medical record yet (the server answers 404). */
export async function fetchCampMedicalRecord(id: string, signal?: AbortSignal): Promise<CampMedicalRecord | undefined> {
  try {
    return await request<CampMedicalRecord>(`${enrollmentUrl(id)}/medical`, { signal });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.message === 'Medical record not found') return undefined;
    throw error;
  }
}

export function saveCampMedicalRecord(id: string, input: CampMedicalInput): Promise<CampMedicalRecord> {
  return request<CampMedicalRecord>(`${enrollmentUrl(id)}/medical`, sendJson('PUT', input));
}

/** Deletes every medical record of the current season; answers how many. It cannot be undone. */
export function purgeCampMedicalRecords(): Promise<{ count: number }> {
  return request<{ count: number }>('/api/camp/season/medical-purge', sendJson('POST', { confirm: true }));
}
