import type { Scholarship, ScholarshipType } from './scholarship.types.js';

export interface ScholarshipRepository {
  listTypes(): Promise<ScholarshipType[]>;
  /** Adds or replaces a kind. A name already taken, ignoring case and accents, is a `ConflictError`. */
  saveType(type: ScholarshipType): Promise<void>;
  /** Every grant, annulled ones included, in the order they were made. */
  list(): Promise<Scholarship[]>;
  /**
   * Reads the member's grants, runs `change` and stores the grant it returns, as one unit: two grants made at once can
   * never both pass the overlap check. Throwing inside `change` stores nothing.
   */
  change(memberId: string, change: (current: Scholarship[]) => Scholarship): Promise<Scholarship>;
  /** Deletes the grants of a member whose registration was undone. Only the enrollment calls it. */
  removeForMember(memberId: string): Promise<boolean>;
}
