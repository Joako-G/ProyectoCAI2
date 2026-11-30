import { useCallback, useEffect, useState } from 'react';
import { fetchRentalCharges } from '../services/rentals-api';
import type { RentalCharge, RentalChargeFilters } from '../types/rental';
import { describeRentalError } from '../utils/rental-format';

export type RentalChargesState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; charges: RentalCharge[] };

/** The rental history for the applied filters, newest first; `reload` reads it again. */
export function useRentalCharges({ tenantId, spaceId, period }: RentalChargeFilters) {
  const [state, setState] = useState<RentalChargesState>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchRentalCharges({ tenantId, spaceId, period }, controller.signal).then(
      (charges) => {
        if (!controller.signal.aborted) setState({ phase: 'ready', charges });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState({ phase: 'error', message: describeRentalError(error).message });
      },
    );
    return () => controller.abort();
  }, [tenantId, spaceId, period, attempt]);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);
  return { state, reload };
}
