// Mirrors the backend response shapes (backend/src/modules/scholarships/scholarship.types.ts).
import type { Period } from '../../payments/types/payment';

export type BenefitConcept = 'enrollment' | 'socialFee' | 'activityFee' | 'carnetReplacement';

/** How much of one concept is covered: a whole percentage, or whole pesos. */
export interface Coverage {
  kind: 'percent' | 'amount';
  value: number;
}

export type FeeCoverage = Record<BenefitConcept, Coverage>;

export interface ScholarshipTypeInput {
  name: string;
  coverage: FeeCoverage;
  /** Months a grant lasts unless the secretary says otherwise; null means no expiry. */
  durationMonths: number | null;
  /** Whether what is left to pay of an activity fee takes the late surcharge. */
  surcharge: boolean;
}

export interface ScholarshipType extends ScholarshipTypeInput {
  id: string;
  status: 'active' | 'inactive';
  createdAt: string;
}

/** A scholarship granted to a member, with the terms its kind had that day. */
export interface Scholarship {
  id: string;
  memberId: string;
  typeId: string;
  name: string;
  coverage: FeeCoverage;
  surcharge: boolean;
  /** First and last months covered, both inclusive; `through` null has no end. */
  from: Period;
  through: Period | null;
  note?: string;
  annulledAt?: string;
}

export interface ScholarshipRow extends Scholarship {
  memberNumber: string;
  memberName: string;
}

export interface ScholarshipGrantInput {
  typeId: string;
  from: Period;
  through: Period | null;
  note?: string;
}
