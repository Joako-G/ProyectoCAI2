import { describe, expect, it } from 'vitest';
import { buildCampSeason, buildEnrollment } from '../test/fixtures';
import { countCampList, filterCampList, modalityOptions, NO_LIST_FILTERS, seasonMark, stayBar, stayStatus } from './camp-list';

const today = '2026-12-20';
const mora = buildEnrollment();
const teo = buildEnrollment({ id: 'enr-2', firstName: 'Teófilo', lastName: 'Núñez', dni: '51222333', turno: 'afternoon', modality: 'month', startsOn: '2027-01-04', endsOn: '2027-01-31' });
const list = { enrollments: [mora, teo], charged: new Set(['enr-1']) };
const idsWith = (filters: Partial<typeof NO_LIST_FILTERS>) => filterCampList(list, { ...NO_LIST_FILTERS, ...filters }, today).map(({ id }) => id);

describe('filterCampList', () => {
  it('combines the filters', () => {
    expect(idsWith({})).toEqual(['enr-1', 'enr-2']);
    expect(idsWith({ turno: 'afternoon' })).toEqual(['enr-2']);
    expect(idsWith({ modality: 'fortnight' })).toEqual(['enr-1']);
    expect(idsWith({ todayOnly: true })).toEqual(['enr-1']);
    expect(idsWith({ unpaidOnly: true })).toEqual(['enr-2']);
    expect(idsWith({ unpaidOnly: true, turno: 'morning' })).toEqual([]);
  });

  it('searches by name in any order, without accents, and by DNI with or without dots', () => {
    expect(idsWith({ text: 'nunez teo' })).toEqual(['enr-2']);
    expect(idsWith({ text: '51.222' })).toEqual(['enr-2']);
    expect(idsWith({ text: '50111' })).toEqual(['enr-1']);
    expect(idsWith({ text: '  ' })).toEqual(['enr-1', 'enr-2']);
    expect(idsWith({ text: 'zzz' })).toEqual([]);
  });
});

it('counts who comes today, each turno and who is not charged', () => {
  expect(countCampList(list, today)).toEqual({ today: 1, morning: 1, afternoon: 1, unpaid: 1 });
});

describe('stayStatus', () => {
  it.each([
    ['2026-12-10', 'Empieza en 4 días'],
    ['2026-12-13', 'Empieza mañana'],
    ['2026-12-14', 'Quedan 14 días'],
    ['2026-12-27', 'Queda 1 día'],
    ['2026-12-28', 'Hoy es el último día'],
    ['2026-12-29', 'Terminó'],
  ])('on %s says "%s"', (date, text) => expect(stayStatus(mora, date)).toBe(text));
});

describe('modalityOptions', () => {
  it('offers the prices of the season and those an enrollment kept after they were removed', () => {
    const old = buildEnrollment({ modality: 'old', modalityName: 'Vieja' });
    expect(modalityOptions([buildEnrollment(), old], buildCampSeason()).map(({ label }) => label)).toEqual(['Semana', 'Quincena', 'Mes completo', 'Vieja']);
    expect(modalityOptions([buildEnrollment()])).toEqual([{ value: 'fortnight', label: 'Quincena' }]);
  });
});

describe('season bar', () => {
  // Ten days, both ends included.
  const season = buildCampSeason({ startDate: '2026-12-01', endDate: '2026-12-10' });

  it('places a stay inside the season', () => {
    expect(stayBar({ startsOn: '2026-12-03', endsOn: '2026-12-05' }, season)).toEqual({ left: 20, width: 30 });
  });

  it('cuts a stay that goes past the season, and omits one outside it', () => {
    expect(stayBar({ startsOn: '2026-12-08', endsOn: '2026-12-31' }, season)).toEqual({ left: 70, width: 30 });
    expect(stayBar({ startsOn: '2027-01-08', endsOn: '2027-01-31' }, season)).toBeUndefined();
  });

  it('marks today only during the season', () => {
    expect(seasonMark('2026-12-01', season)).toBe(5);
    expect(seasonMark('2026-11-30', season)).toBeUndefined();
    expect(seasonMark('2026-12-11', season)).toBeUndefined();
  });
});
