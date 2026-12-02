import { request } from '../../members/services/members-api';
import type { PadronFilters, PadronRow } from '../types/padron';

/** The padron for the chosen filters; the server decides who is listed. */
export function fetchPadron({ status, minMonths, search }: PadronFilters, signal?: AbortSignal): Promise<PadronRow[]> {
  const query = new URLSearchParams({ status, minMonths: String(minMonths) });
  const term = search.trim();
  if (term) query.set('search', term);
  return request<PadronRow[]>(`/api/padron?${query.toString()}`, { signal });
}
