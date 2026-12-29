import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * The camp forms are longer than the screen, so a refused save goes to the first wrong field instead of looking like
 * nothing happened. Put `formRef` on the form and call `focusFirstError` once its errors are set.
 */
export function useFocusFirstError() {
  const formRef = useRef<HTMLFormElement>(null);
  const [request, setRequest] = useState(0);

  useEffect(() => {
    if (request > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [request]);

  const focusFirstError = useCallback(() => setRequest((current) => current + 1), []);
  return { formRef, focusFirstError };
}
