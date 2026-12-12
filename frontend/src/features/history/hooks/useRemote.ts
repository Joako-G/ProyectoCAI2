import { useCallback, useEffect, useRef, useState } from 'react';

export type Remote<T> =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; data: T };

/**
 * Loads one read-only resource and cancels the read a newer one replaces. `key` says which resource it is: when it
 * changes the data is read again. A null `load` means there is nothing to read (idle).
 */
export function useRemote<T>(load: ((signal: AbortSignal) => Promise<T>) | null, key: string, describeError: (error: unknown) => string) {
  const [state, setState] = useState<Remote<T>>(load ? { phase: 'loading' } : { phase: 'idle' });
  const [attempt, setAttempt] = useState(0);
  // The latest closures, so a new function each render does not read again; only the key and a retry do.
  const latest = useRef({ load, describeError });
  latest.current = { load, describeError };

  useEffect(() => {
    const { load: current } = latest.current;
    if (!current) {
      setState({ phase: 'idle' });
      return undefined;
    }
    const controller = new AbortController();
    setState({ phase: 'loading' });
    current(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setState({ phase: 'ready', data }); },
      (error: unknown) => { if (!controller.signal.aborted) setState({ phase: 'error', message: latest.current.describeError(error) }); },
    );
    return () => controller.abort();
  }, [key, attempt]);

  const reload = useCallback(() => setAttempt((count) => count + 1), []);
  return { state, reload };
}
