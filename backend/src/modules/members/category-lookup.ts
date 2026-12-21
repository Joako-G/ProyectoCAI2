// Port owned by the members module: the only thing it needs to know about the categories the secretaries manage.
export interface CategoryRef {
  /** The name a member stores in `category`. Unique ignoring case and accents. */
  name: string;
  status: 'active' | 'inactive';
  minAge: number;
  /** Absent means no upper bound. */
  maxAge?: number;
}

export interface CategoryLookup {
  /** Every category the club has, retired ones included: a member keeps holding a retired name. */
  list(): Promise<CategoryRef[]>;
}
