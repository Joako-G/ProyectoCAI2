import type { AgeCategory } from './age-category.types.js';

export interface AgeCategoryMutation<R> {
  categories: AgeCategory[];
  result: R;
}

export interface AgeCategoryRepository {
  list(): Promise<AgeCategory[]>;
  // Runs read-check-write as one unit; throwing inside `change` aborts without writing.
  mutate<R>(change: (categories: AgeCategory[]) => AgeCategoryMutation<R>): Promise<R>;
}
