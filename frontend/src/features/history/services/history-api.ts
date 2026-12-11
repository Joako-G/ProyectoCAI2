import { request } from '../../members/services/members-api';
import type { HistoryMonth, HistoryMonthRows, HistorySearchResult } from '../types/history';

// The history is read-only: every call here is a GET and the server has no other method on these routes.

export function fetchHistoryMonths(signal?: AbortSignal): Promise<HistoryMonth[]> {
  return request<HistoryMonth[]>('/api/history/months', { signal });
}

export function fetchHistoryMonth(period: string, signal?: AbortSignal): Promise<HistoryMonthRows> {
  return request<HistoryMonthRows>(`/api/history/months/${encodeURIComponent(period)}`, { signal });
}

/** Name, DNI or receipt number across every month. */
export function searchHistory(text: string, signal?: AbortSignal): Promise<HistorySearchResult> {
  return request<HistorySearchResult>(`/api/history/search?q=${encodeURIComponent(text)}`, { signal });
}
