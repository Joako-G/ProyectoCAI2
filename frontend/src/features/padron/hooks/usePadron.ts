import { useCallback, useEffect, useState } from 'react';
import { describeError } from '../../disciplines/hooks/useDisciplinesList';
import { fetchPadron } from '../services/padron-api';
import type { PadronFilters, PadronRow } from '../types/padron';

export type PadronState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; rows: PadronRow[] };

/** Loads the padron for the filters, and again when they change or on `reload`; a read that a newer one replaces is cancelled. */
export function usePadron({ status, minMonths, search }: PadronFilters) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PadronState>({ phase: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    setState({ phase: 'loading' });
    fetchPadron({ status, minMonths, search }, controller.signal).then(
      (rows) => {
        if (!controller.signal.aborted) setState({ phase: 'ready', rows });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState({ phase: 'error', message: describeError(error) });
      },
    );
    return () => controller.abort();
  }, [status, minMonths, search, attempt]);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);
  return { state, reload };
}
