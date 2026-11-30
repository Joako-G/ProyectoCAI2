import { useEffect, useState } from 'react';
import { fetchTrialClasses } from '../../payments/services/trial-classes-api';
import type { TrialClass } from '../../payments/types/trial-class';
import { describeReadError } from '../../payments/utils/payment-format';

export type MemberTrialClassesState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; trialClasses: TrialClass[] };

/**
 * Reads the trial classes of a member's DNI (`GET /api/payments/trial-classes?dni=`, through the payments service)
 * for the record. The caller mounts it only for users who hold `payments:read`; a failed read is reported in the
 * state and never throws.
 */
export function useMemberTrialClasses(dni: string): MemberTrialClassesState {
  const [state, setState] = useState<MemberTrialClassesState>({ phase: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    setState({ phase: 'loading' });
    fetchTrialClasses({ dni, disciplineId: '' }, controller.signal).then(
      (trialClasses) => {
        if (!controller.signal.aborted) setState({ phase: 'ready', trialClasses });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState({ phase: 'error', message: describeReadError(error) });
      },
    );
    return () => controller.abort();
  }, [dni]);

  return state;
}
