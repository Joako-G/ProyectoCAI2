import { request, sendJson } from '../../members/services/members-api';
import type { CampSeason } from '../types/camp';

// The HTTP plumbing and error contract are shared with the members client.
const SEASON_URL = '/api/camp/season';

export function fetchCampSeason(signal?: AbortSignal): Promise<CampSeason> {
  return request<CampSeason>(SEASON_URL, { signal });
}

export function saveCampSeason(season: CampSeason): Promise<CampSeason> {
  return request<CampSeason>(SEASON_URL, sendJson('PUT', season));
}
