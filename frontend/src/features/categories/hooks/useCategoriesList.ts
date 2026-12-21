import { useCallback, useEffect, useState } from 'react';
import { ApiError, fetchCategories } from '../services/categories-api';
import type { Category, CategoryStatusFilter } from '../types/category';

export type CategoriesListState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; categories: Category[] };

export const NETWORK_ERROR_MESSAGE = 'No se pudo conectar con el servidor.';

export function describeError(error: unknown): string {
  return error instanceof ApiError ? error.message : NETWORK_ERROR_MESSAGE;
}

/** Container logic of the categories list: fetches for the given filter, which the caller owns. */
export function useCategoriesList(status: CategoryStatusFilter) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<CategoriesListState>({ phase: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    setState({ phase: 'loading' });

    fetchCategories(status, controller.signal).then(
      (categories) => {
        if (!controller.signal.aborted) setState({ phase: 'ready', categories });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState({ phase: 'error', message: describeError(error) });
      },
    );

    return () => controller.abort();
  }, [status, attempt]);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);

  return { state, reload };
}
