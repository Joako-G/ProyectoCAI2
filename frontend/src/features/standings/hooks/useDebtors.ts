import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchDebtors, refreshStandings } from '../services/standings-api';
import type { DebtorList } from '../types/standing';
import { describeLoadError, describeRefreshError } from '../utils/standing-format';

export type DebtorsState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; list: DebtorList };

export type RefreshState = { phase: 'idle' } | { phase: 'running' } | { phase: 'error'; message: string };

/** Loads the debtors, cancels a read that a newer one replaces, and runs the daily check now. */
export function useDebtors() {
  const [state, setState] = useState<DebtorsState>({ phase: 'loading' });
  const [refresh, setRefresh] = useState<RefreshState>({ phase: 'idle' });
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    try {
      const list = await fetchDebtors(current.signal);
      if (!current.signal.aborted) setState({ phase: 'ready', list });
    } catch (error: unknown) {
      if (!current.signal.aborted) setState({ phase: 'error', message: describeLoadError(error) });
    }
  }, []);

  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);

  const reload = useCallback(() => {
    setState({ phase: 'loading' });
    void load();
  }, [load]);

  // The list stays on screen while it works and after a failure: only the notice changes.
  const refreshNow = useCallback(async () => {
    setRefresh({ phase: 'running' });
    try {
      await refreshStandings();
    } catch (error: unknown) {
      setRefresh({ phase: 'error', message: describeRefreshError(error) });
      return;
    }
    setRefresh({ phase: 'idle' });
    await load();
  }, [load]);

  return { state, refresh, reload, refreshNow };
}
