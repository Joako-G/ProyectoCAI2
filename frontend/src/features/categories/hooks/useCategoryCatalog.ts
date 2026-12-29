import { useCallback, useEffect, useState } from 'react';
import { fetchCategories } from '../services/categories-api';
import type { Category } from '../types/category';
import { describeError } from './useCategoriesList';

export type CategoryCatalogState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; categories: Category[] };

export interface CategoryCatalog {
  state: CategoryCatalogState;
  retry: () => void;
}

/** Categories to display: the whole list (active and retired) once loaded, none before. */
export function catalogCategories({ state }: CategoryCatalog): Category[] {
  return state.phase === 'ready' ? state.categories : [];
}

/**
 * Loads the whole category list once per mount, for the screens that assign one. Retired categories come
 * along: a member who holds one must keep it when their other fields are edited.
 */
export function useCategoryCatalog(): CategoryCatalog {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<CategoryCatalogState>({ phase: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    setState({ phase: 'loading' });

    fetchCategories('all', controller.signal).then(
      (categories) => {
        if (!controller.signal.aborted) setState({ phase: 'ready', categories });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState({ phase: 'error', message: describeError(error) });
      },
    );

    return () => controller.abort();
  }, [attempt]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  return { state, retry };
}
