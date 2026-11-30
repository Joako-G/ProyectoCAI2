import { useCallback, useEffect, useState } from 'react';
import { fetchAgreements, fetchSpaces, fetchTenants } from '../services/rentals-api';
import type { RentalAgreement, RentalSpace, RentalTenant } from '../types/rental';
import { describeRentalError } from '../utils/rental-format';

export type RentalCatalogState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; spaces: RentalSpace[]; tenants: RentalTenant[]; agreements: RentalAgreement[] };

/** The spaces, tenants and agreements, inactive ones included; `reload` reads them again. */
export function useRentalCatalog() {
  const [state, setState] = useState<RentalCatalogState>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([fetchSpaces(controller.signal), fetchTenants(controller.signal), fetchAgreements(controller.signal)]).then(
      ([spaces, tenants, agreements]) => {
        if (!controller.signal.aborted) setState({ phase: 'ready', spaces, tenants, agreements });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState({ phase: 'error', message: describeRentalError(error).message });
      },
    );
    return () => controller.abort();
  }, [attempt]);

  // The rows stay on screen while a re-read is in flight, so a table does not flash empty after a write.
  const reload = useCallback(() => setAttempt((current) => current + 1), []);
  return { state, reload };
}
