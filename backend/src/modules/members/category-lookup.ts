// Port owned by the members module: the only thing it needs to know about the categories the secretaries manage.
export interface CategoryRef {
  /** The discipline it belongs to; absent on one loaded before migration 217, which is never offered. */
  disciplineId?: string;
  /** The name a member stores for that discipline. Unique within it, ignoring case and accents. */
  name: string;
  status: 'active' | 'inactive';
  minAge: number;
  /** Absent means no upper bound. */
  maxAge?: number;
}

export interface CategoryLookup {
  /** Every category of every discipline, retired ones included: a member keeps holding a retired name. */
  list(): Promise<CategoryRef[]>;
}
