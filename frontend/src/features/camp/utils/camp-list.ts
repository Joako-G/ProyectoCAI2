import type { CampSeason } from '../types/camp';
import type { CampEnrollment, CampTurno } from '../types/enrollment';

/** The filters of the list on screen; they apply over the enrollments already loaded. */
export interface CampListFilters {
  /** Name or DNI. */
  text: string;
  turno: CampTurno | '';
  modality: string;
  todayOnly: boolean;
  unpaidOnly: boolean;
}

export const NO_LIST_FILTERS: CampListFilters = { text: '', turno: '', modality: '', todayOnly: false, unpaidOnly: false };

export interface CampListData {
  enrollments: CampEnrollment[];
  /** Ids of the enrollments with a live charge. */
  charged: ReadonlySet<string>;
}

type Stay = Pick<CampEnrollment, 'startsOn' | 'endsOn'>;
type SeasonDates = Pick<CampSeason, 'startDate' | 'endDate'>;

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const attends = ({ startsOn, endsOn }: Stay, day: string) => startsOn <= day && day <= endsOn;

function matchesText(enrollment: CampEnrollment, text: string): boolean {
  const query = fold(text).trim();
  if (/^[\d.\s]+$/.test(query)) return enrollment.dni.includes(query.replace(/\D/g, ''));
  const name = fold(`${enrollment.firstName} ${enrollment.lastName}`);
  return query.split(/\s+/).every((word) => name.includes(word));
}

export function filterCampList({ enrollments, charged }: CampListData, filters: CampListFilters, today: string): CampEnrollment[] {
  return enrollments.filter(
    (enrollment) =>
      (filters.turno === '' || enrollment.turno === filters.turno) &&
      (filters.modality === '' || enrollment.modality === filters.modality) &&
      (!filters.todayOnly || attends(enrollment, today)) &&
      (!filters.unpaidOnly || !charged.has(enrollment.id)) &&
      matchesText(enrollment, filters.text),
  );
}

/** The prices to filter by: the season's, and those an enrollment kept after they were removed. */
export function modalityOptions(enrollments: readonly CampEnrollment[], season?: CampSeason): Array<{ value: string; label: string }> {
  const names = new Map(enrollments.map(({ modality, modalityName }) => [modality, modalityName]));
  const current = (season?.rates ?? []).map(({ id, name }) => ({ value: id, label: name }));
  const kept = [...names].filter(([id]) => !current.some(({ value }) => value === id)).map(([value, label]) => ({ value, label }));
  return [...current, ...kept];
}

export interface CampListCounts {
  today: number;
  morning: number;
  afternoon: number;
  unpaid: number;
}

export function countCampList({ enrollments, charged }: CampListData, today: string): CampListCounts {
  const count = (test: (enrollment: CampEnrollment) => boolean) => enrollments.filter(test).length;
  return {
    today: count((enrollment) => attends(enrollment, today)),
    morning: count(({ turno }) => turno === 'morning'),
    afternoon: count(({ turno }) => turno === 'afternoon'),
    unpaid: count(({ id }) => !charged.has(id)),
  };
}

/** Where a stay is on a day: about to start, under way or over. */
export function stayStatus({ startsOn, endsOn }: Stay, today: string): string {
  if (today > endsOn) return 'Terminó';
  if (today < startsOn) {
    const days = daysBetween(today, startsOn);
    return days === 1 ? 'Empieza mañana' : `Empieza en ${days} días`;
  }
  const left = daysBetween(today, endsOn);
  if (left === 0) return 'Hoy es el último día';
  return left === 1 ? 'Queda 1 día' : `Quedan ${left} días`;
}

const seasonDays = ({ startDate, endDate }: SeasonDates) => daysBetween(startDate, endDate) + 1;

/** The stay as percentages of the season, cut to its ends; nothing when it falls outside. */
export function stayBar({ startsOn, endsOn }: Stay, season: SeasonDates): { left: number; width: number } | undefined {
  const from = startsOn > season.startDate ? startsOn : season.startDate;
  const to = endsOn < season.endDate ? endsOn : season.endDate;
  if (from > to) return undefined;
  const total = seasonDays(season);
  return { left: (daysBetween(season.startDate, from) / total) * 100, width: ((daysBetween(from, to) + 1) / total) * 100 };
}

/** The middle of a day as a percentage of the season; nothing outside it. */
export function seasonMark(day: string, season: SeasonDates): number | undefined {
  if (day < season.startDate || day > season.endDate) return undefined;
  return ((daysBetween(season.startDate, day) + 0.5) / seasonDays(season)) * 100;
}
