import { useEffect, useState } from 'react';
import { fetchStandingHistory } from '../services/standings-api';
import type { StandingChange } from '../types/standing';

export type HistoryState =
  | { phase: 'loading' }
  | { phase: 'error' }
  | { phase: 'ready'; history: StandingChange[] };

/** Loads the standing history of one member and drops the answer if the dialog closes first. */
export function useStandingHistory(memberId: string): HistoryState {
  const [state, setState] = useState<HistoryState>({ phase: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    fetchStandingHistory(memberId, controller.signal)
      .then((history) => { if (!controller.signal.aborted) setState({ phase: 'ready', history }); })
      .catch(() => { if (!controller.signal.aborted) setState({ phase: 'error' }); });
    return () => controller.abort();
  }, [memberId]);

  return state;
}
