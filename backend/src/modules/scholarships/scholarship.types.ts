import type { FeeCoverage } from '../payments/fee-benefit.js';
import type { Period } from '../payments/pricing.types.js';

export type ScholarshipTypeStatus = 'active' | 'inactive';

/** A kind of scholarship as the club defines it (odd/tasks/scholarships.md). */
export interface ScholarshipTypeInput {
  name: string;
  coverage: FeeCoverage;
  /** How many months a grant lasts unless the secretary says otherwise; null means no expiry. */
  durationMonths: number | null;
  /** Whether what is left to pay of an activity fee takes the late surcharge. */
  surcharge: boolean;
}

export interface ScholarshipType extends ScholarshipTypeInput {
  id: string;
  status: ScholarshipTypeStatus;
  /** ISO instant. */
  createdAt: string;
}

/** A scholarship granted to a member. It copies its kind, so editing the kind never rewrites past months. */
export interface Scholarship {
  id: string;
  memberId: string;
  typeId: string;
  name: string;
  coverage: FeeCoverage;
  surcharge: boolean;
  /** First and last months it covers, both inclusive; `through` null has no end. */
  from: Period;
  through: Period | null;
  /** Free text of the secretary, such as who decided it. It never reaches the audit log. */
  note?: string;
  grantedBy: string;
  grantedAt: string;
  annulledBy?: string;
  annulledAt?: string;
}

/** What the secretary fills in. An absent `through` takes the kind's duration; null means no expiry. */
export interface ScholarshipGrantInput {
  typeId: string;
  from: Period;
  through?: Period | null;
  note?: string;
}

/** A granted scholarship with who holds it, for the list of scholars. */
export interface ScholarshipRow extends Scholarship {
  memberNumber: string;
  memberName: string;
}
