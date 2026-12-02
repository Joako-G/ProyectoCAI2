import type { PadronQuery, PadronRow, PadronStatus } from './padron.types.js';

export const DEFAULT_MIN_MONTHS = 6;

// Ports owned by the padron module; the members and disciplines services satisfy them as they are.
export interface PadronDeps {
  members: {
    list(query: { search?: string; status?: PadronStatus }): Promise<Array<{
      id: string;
      memberNumber: string;
      firstName: string;
      lastName: string;
      dni: string;
      memberSince: string;
      status: PadronStatus;
      disciplineIds: readonly string[];
      deactivation?: { date: string };
    }>>;
  };
  disciplines: { findByIds(ids: readonly string[]): Promise<Array<{ id: string; name: string }>> };
  // Who is up to date through a month (YYYY-MM); the reports' account standing satisfies it as it is.
  standing: { upToDate(period: string): Promise<ReadonlySet<string>> };
  // Club-calendar date (YYYY-MM-DD) of today.
  today: () => string;
}

/** Whole months between two YYYY-MM-DD dates; a month counts once its day of the month has come round. */
export function wholeMonthsBetween(from: string, to: string): number {
  const [fromYear, fromMonth, fromDay] = from.split('-').map(Number) as [number, number, number];
  const [toYear, toMonth, toDay] = to.split('-').map(Number) as [number, number, number];
  const months = (toYear - fromYear) * 12 + (toMonth - fromMonth) - (toDay < fromDay ? 1 : 0);
  return Math.max(0, months);
}

export function createPadronService({ members, disciplines, standing, today }: PadronDeps) {
  return {
    // Members (already sorted by name) with at least `minMonths` of tenure, for the club vote: an active
    // member is listed only when up to date through the current month; a baja is listed when its status is asked for.
    async list({ search, status, minMonths = DEFAULT_MIN_MONTHS }: PadronQuery = {}): Promise<PadronRow[]> {
      const found = await members.list({ ...(search ? { search } : {}), ...(status ? { status } : {}) });
      const now = today();
      const upToDate = await standing.upToDate(now.slice(0, 7));
      const named = new Map(
        (await disciplines.findByIds([...new Set(found.flatMap((member) => member.disciplineIds))])).map((discipline) => [discipline.id, discipline.name]),
      );

      const rows: PadronRow[] = [];
      for (const member of found) {
        if (member.status === 'active' && !upToDate.has(member.id)) continue;
        const endDate = member.status === 'inactive' ? member.deactivation?.date : undefined;
        const tenureMonths = wholeMonthsBetween(member.memberSince, endDate ?? now);
        if (tenureMonths < minMonths) continue;
        rows.push({
          memberId: member.id,
          memberNumber: member.memberNumber,
          firstName: member.firstName,
          lastName: member.lastName,
          dni: member.dni,
          disciplines: member.disciplineIds.flatMap((id) => named.get(id) ?? []).sort((a, b) => a.localeCompare(b, 'es')),
          memberSince: member.memberSince,
          tenureMonths,
          status: member.status,
          ...(endDate ? { endDate } : {}),
        });
      }
      return rows;
    },
  };
}

export type PadronService = ReturnType<typeof createPadronService>;
