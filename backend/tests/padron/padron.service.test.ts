import { describe, expect, it } from 'vitest';
import { createPadronService } from '../../src/modules/padron/padron.service.js';

interface MemberRow {
  id: string;
  memberNumber: string;
  firstName: string;
  lastName: string;
  dni: string;
  memberSince: string;
  status: 'active' | 'inactive';
  disciplineIds: string[];
  deactivation?: { date: string; reason: string };
}

const members: MemberRow[] = [
  { id: 'm1', memberNumber: '0001', firstName: 'Lucía', lastName: 'Ríos', dni: '30111222', memberSince: '2025-03-10', status: 'active', disciplineIds: ['d-volley', 'd-basket'] },
  { id: 'm2', memberNumber: '0002', firstName: 'Abel', lastName: 'Paz', dni: '28111222', memberSince: '2024-02-01', status: 'inactive', disciplineIds: ['d-basket'], deactivation: { date: '2025-12-15', reason: 'Se mudó' } },
  { id: 'm3', memberNumber: '0003', firstName: 'Tomás', lastName: 'Gómez', dni: '50111222', memberSince: '2026-08-20', status: 'active', disciplineIds: ['d-volley'] },
  { id: 'm4', memberNumber: '0004', firstName: 'Eva', lastName: 'Luna', dni: '33111222', memberSince: '2026-06-02', status: 'active', disciplineIds: ['d-gone'] },
  { id: 'm5', memberNumber: '0005', firstName: 'Raúl', lastName: 'Vega', dni: '27111222', memberSince: '2024-05-05', status: 'active', disciplineIds: ['d-basket'] },
];
const disciplines = [
  { id: 'd-volley', name: 'Vóley' },
  { id: 'd-basket', name: 'Básquet' },
];

const upToDateIds = ['m1', 'm3', 'm4'];

function build(today = '2026-12-02') {
  return createPadronService({
    members: {
      list: async ({ search = '', status } = {}) => members.filter((member) =>
        (!status || member.status === status)
        && `${member.firstName} ${member.lastName} ${member.dni} ${member.memberNumber}`.toLowerCase().includes(search.toLowerCase())),
    },
    disciplines: { findByIds: async (ids) => disciplines.filter((discipline) => ids.includes(discipline.id)) },
    standing: { upToDate: async () => new Set(upToDateIds) },
    today: () => today,
  });
}

describe('padron service', () => {
  it('lists one row per member with the register fields, tenure and status', async () => {
    const rows = await build().list({ minMonths: 0 });
    expect(rows.find((row) => row.memberId === 'm1')).toEqual({
      memberId: 'm1',
      memberNumber: '0001',
      firstName: 'Lucía',
      lastName: 'Ríos',
      dni: '30111222',
      disciplines: ['Básquet', 'Vóley'],
      memberSince: '2025-03-10',
      tenureMonths: 20,
      status: 'active',
    });
  });

  it('counts a former member up to the day of the baja and shows the baja date', async () => {
    const row = (await build().list({ minMonths: 0 })).find((entry) => entry.memberId === 'm2');
    expect(row).toMatchObject({ status: 'inactive', endDate: '2025-12-15', tenureMonths: 22 });
  });

  it('counts only whole months: a member is not at N months until the day of the month comes round', async () => {
    const service = build('2026-12-02');
    // 2026-06-02 -> exactly 6 months; 2026-08-20 -> 3 months and 13 days.
    const ids = (await service.list({ minMonths: 6 })).map((row) => row.memberId);
    expect(ids).toContain('m4');
    expect(ids).not.toContain('m3');
    const earlier = (await build('2026-12-01').list({ minMonths: 6 })).map((row) => row.memberId);
    expect(earlier).not.toContain('m4');
  });

  it('uses 6 months as the default minimum and lists everyone when the minimum is 0', async () => {
    const service = build();
    expect((await service.list()).map((row) => row.memberId).sort()).toEqual(['m1', 'm2', 'm4']);
    expect(await service.list({ minMonths: 0 })).toHaveLength(4);
  });

  it('filters by status and by search', async () => {
    const service = build();
    expect((await service.list({ minMonths: 0, status: 'inactive' })).map((row) => row.memberId)).toEqual(['m2']);
    expect((await service.list({ minMonths: 0, search: '30111222' })).map((row) => row.memberId)).toEqual(['m1']);
  });

  it('never lists an active member who owes fees, even with years of tenure and when everyone is asked for', async () => {
    const service = build();
    expect((await service.list({ minMonths: 0 })).map((row) => row.memberId)).not.toContain('m5');
    expect((await service.list({ minMonths: 0, status: 'active' })).map((row) => row.memberId)).not.toContain('m5');
  });

  it('asks the standing source for the month of today and still lists a baja, which owes no standing', async () => {
    const asked: string[] = [];
    const service = createPadronService({
      members: { list: async () => members.filter((member) => member.id === 'm2') },
      disciplines: { findByIds: async () => disciplines },
      standing: { upToDate: async (period) => { asked.push(period); return new Set(); } },
      today: () => '2026-12-02',
    });
    expect((await service.list({ status: 'inactive' })).map((row) => row.memberId)).toEqual(['m2']);
    expect(asked).toEqual(['2026-12']);
  });

  it('skips a discipline that no longer exists instead of failing', async () => {
    const row = (await build().list({ minMonths: 0 })).find((entry) => entry.memberId === 'm4');
    expect(row?.disciplines).toEqual([]);
  });
});
