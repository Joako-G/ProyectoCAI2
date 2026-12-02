export type PadronStatusFilter = 'active' | 'inactive' | 'all';
export type PadronMemberStatus = 'active' | 'inactive';

// One member of the padron, as GET /api/padron returns it. Dates are YYYY-MM-DD.
export interface PadronRow {
  memberId: string;
  memberNumber: string;
  firstName: string;
  lastName: string;
  dni: string;
  disciplines: string[];
  memberSince: string;
  tenureMonths: number;
  status: PadronMemberStatus;
  // The baja date; only on an inactive member.
  endDate?: string;
}

export interface PadronFilters {
  status: PadronStatusFilter;
  minMonths: number;
  search: string;
}
