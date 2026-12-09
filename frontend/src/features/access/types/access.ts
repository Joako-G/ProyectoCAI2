/** Mirrors `AccessCheck` in backend/src/modules/access/access.types.ts. */
export type AccessResult = 'green' | 'yellow' | 'red';
export type AccessReason = 'up_to_date' | 'debtor' | 'deregistered' | 'inactive' | 'not_found' | 'not_recognized';

export interface AccessCheck {
  result: AccessResult;
  reason: AccessReason;
  /** Absent when the DNI is not registered. */
  member?: {
    memberNumber: string;
    name: string;
    unpaidPeriodCount: number;
    /** Debtor and deregistered members only: the owed months already due. */
    dueMonthCount?: number;
    /** YYYY-MM; up to date members only. */
    paidThrough?: string;
    /** YYYY-MM-DD; only with paidThrough: last day to pay the next month without surcharge. */
    dueDate?: string;
    /** YYYY-MM; debtor and deregistered members only. */
    debtSince?: string;
  };
}
