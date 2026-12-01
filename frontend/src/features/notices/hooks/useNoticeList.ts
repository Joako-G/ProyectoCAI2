import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchDebtNotices, fetchDueSoonNotices } from '../services/notices-api';
import { describeLoadError } from '../utils/notice-format';

export type NoticeListState<List> =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; list: List };

/** Loads one notice list and cancels a read that a newer one replaces. `fetchList` must be stable across renders. */
function useNoticeList<List>(fetchList: (signal: AbortSignal) => Promise<List>) {
  const [state, setState] = useState<NoticeListState<List>>({ phase: 'loading' });
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    try {
      const list = await fetchList(current.signal);
      if (!current.signal.aborted) setState({ phase: 'ready', list });
    } catch (error: unknown) {
      if (!current.signal.aborted) setState({ phase: 'error', message: describeLoadError(error) });
    }
  }, [fetchList]);

  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);

  const reload = useCallback(() => {
    setState({ phase: 'loading' });
    void load();
  }, [load]);

  return { state, reload };
}

/** The members with debt, as of today. */
export const useDebtNotices = () => useNoticeList(fetchDebtNotices);

/** The members whose current month falls due soon. */
export const useDueSoonNotices = () => useNoticeList(fetchDueSoonNotices);
