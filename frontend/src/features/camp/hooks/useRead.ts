import { useCallback, useEffect, useState } from 'react';
import { describeCampError } from '../utils/camp-labels';

export type ReadState<T> =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; data: T };

/**
 * One read of the camp screens. `read` must be stable (`useCallback`): a new one reads again from scratch. `reload`
 * reads again keeping what is on screen, and `replace` puts in what a write just returned.
 */
export function useRead<T>(read: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<ReadState<T>>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => setState({ phase: 'loading' }), [read]);

  useEffect(() => {
    const controller = new AbortController();
    read(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setState({ phase: 'ready', data });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState({ phase: 'error', message: describeCampError(error) });
      },
    );
    return () => controller.abort();
  }, [read, attempt]);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);
  const replace = useCallback((data: T) => setState({ phase: 'ready', data }), []);

  return { state, reload, replace };
}
