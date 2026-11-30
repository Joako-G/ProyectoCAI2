/** Counts and ids behind the stat cards on the members screen. Carries no names, DNI or amounts. */
export interface MemberSummary {
  active: number;
  inactive: number;
  /** Active members with no due unpaid month. */
  upToDate: number;
  /** Active members with at least one due unpaid month, below the deregistration threshold. */
  debtors: number;
  /** Active members at or above the deregistration threshold of due unpaid months (deregistered for debt). */
  overdue: number;
  /** Ids of the three standing groups, so the client can filter its loaded list. */
  ids: {
    upToDate: string[];
    debtors: string[];
    overdue: string[];
  };
}
