import { request, sendJson } from '../../members/services/members-api';
import type { AccessCheck } from '../types/access';

/**
 * Whether the member with this DNI may enter today. The DNI goes in the body, never in the URL. `source` is only set by
 * the public screen: the server then limits how many unknown DNIs can be tried; the staff's checks send no source.
 */
export function checkAccess(dni: string, signal?: AbortSignal, source?: 'public-screen'): Promise<AccessCheck> {
  return request<AccessCheck>('/api/access/check', { ...sendJson('POST', source ? { dni, source } : { dni }), signal });
}

/** Whom the camera sees: only the 128-number descriptor is sent, never an image. Answers like the DNI check. */
export function recognizeAccess(descriptor: readonly number[], signal?: AbortSignal): Promise<AccessCheck> {
  return request<AccessCheck>('/api/faces/recognize', { ...sendJson('POST', { descriptor }), signal });
}
