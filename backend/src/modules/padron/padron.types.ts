export type PadronStatus = 'active' | 'inactive';

// One member of the register. Club-calendar dates are YYYY-MM-DD.
export interface PadronRow {
  memberId: string;
  memberNumber: string;
  firstName: string;
  lastName: string;
  dni: string;
  // Names of the member's current disciplines, sorted; a discipline that no longer exists is skipped.
  disciplines: string[];
  memberSince: string;
  // Whole months from memberSince to today (active) or to the baja date (inactive).
  tenureMonths: number;
  status: PadronStatus;
  // The baja date; only on an inactive member.
  endDate?: string;
}

export interface PadronQuery {
  search?: string;
  status?: PadronStatus;
  // Lists members with at least this many months. Defaults to 6.
  minMonths?: number;
}
