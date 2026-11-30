import { request, sendJson } from '../../members/services/members-api';
import type { DebtorList, RefreshResult, StandingChange } from '../types/standing';

/** Debtors and deregistered members as the last run stored them, with today's amounts. */
export function fetchDebtors(signal?: AbortSignal): Promise<DebtorList> {
  return request<DebtorList>('/api/standings/debtors', { signal });
}

/** The changes of standing of one member, newest first. */
export async function fetchStandingHistory(memberId: string, signal?: AbortSignal): Promise<StandingChange[]> {
  const { history } = await request<{ history: StandingChange[] }>(`/api/standings/members/${encodeURIComponent(memberId)}/history`, { signal });
  return history;
}

/** Runs the daily check now (head secretary only). */
export function refreshStandings(): Promise<RefreshResult> {
  return request<RefreshResult>('/api/standings/refresh', sendJson('POST'));
}
