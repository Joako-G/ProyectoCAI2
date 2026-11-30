import { useState } from 'react';
import { describeRentalError, type RentalFailure } from '../utils/rental-format';

/**
 * Runs the writes of a catalog and re-reads it after each one that succeeded. A failure that says the screen is stale
 * (404, 409) also re-reads, so the list shows what the server really holds.
 */
export function useCatalogActions(reload: () => void) {
  const [error, setError] = useState<string>();

  /** A status change (deactivate, reactivate): its failure is shown above the list. */
  async function toggle(action: () => Promise<unknown>): Promise<void> {
    setError(undefined);
    try {
      await action();
      reload();
    } catch (failure) {
      setError(describeRentalError(failure).message);
      reload();
    }
  }

  /** A form save: resolves to undefined when stored, or to why it was not, for the form to show. */
  async function save(action: () => Promise<unknown>): Promise<RentalFailure | undefined> {
    setError(undefined);
    try {
      await action();
      reload();
      return undefined;
    } catch (failure) {
      return describeRentalError(failure);
    }
  }

  return { error, toggle, save };
}
