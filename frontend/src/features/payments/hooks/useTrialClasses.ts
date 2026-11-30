import { useCallback, useEffect, useState } from 'react';
import { fetchTrialClasses } from '../services/trial-classes-api';
import type { TrialClass, TrialClassFilters } from '../types/trial-class';
import { describeTrialClassError } from '../utils/trial-class-format';

export type TrialClassesState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; trialClasses: TrialClass[] };

/** The trial class history for the applied filters, newest first; `reload` reads it again. */
export function useTrialClasses({ dni, disciplineId }: TrialClassFilters) {
  const [state, setState] = useState<TrialClassesState>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchTrialClasses({ dni, disciplineId }, controller.signal).then(
      (trialClasses) => {
        if (!controller.signal.aborted) setState({ phase: 'ready', trialClasses });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState({ phase: 'error', message: describeTrialClassError(error).message });
      },
    );
    return () => controller.abort();
  }, [dni, disciplineId, attempt]);

  // The rows stay on screen while a re-read is in flight, so the table does not flash empty after a write.
  const reload = useCallback(() => setAttempt((current) => current + 1), []);
  return { state, reload };
}
