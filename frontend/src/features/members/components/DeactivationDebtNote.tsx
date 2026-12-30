import { useEffect, useState } from 'react';
import { fetchAccount, previewCharge } from '../../payments/services/payments-api';
import { formatPeriod, formatPesos } from '../../pricing/utils/pricing-format';

type DebtState = { phase: 'loading' } | { phase: 'unknown' } | { phase: 'ready'; periods: string[]; total: number };

/**
 * What the member owes at the moment of deactivating them, because confirming ends that debt. A failed read never
 * blocks the deactivation: the server works the debt out by itself, so only the figure is missing here.
 */
export function DeactivationDebtNote({ memberId }: { memberId: string }) {
  const [state, setState] = useState<DebtState>({ phase: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const { owed } = await fetchAccount(memberId, controller.signal);
      const total = owed.length === 0 ? 0 : (await previewCharge({ memberId, concepts: owed.flatMap((entry) => entry.concepts) })).total;
      if (!controller.signal.aborted) setState({ phase: 'ready', periods: owed.map((entry) => entry.period), total });
    }
    load().catch(() => {
      if (!controller.signal.aborted) setState({ phase: 'unknown' });
    });
    return () => controller.abort();
  }, [memberId]);

  return (
    <p className="deactivation-debt" role="status">
      {state.phase === 'loading' ? 'Calculando lo que debe…' : null}
      {state.phase === 'unknown' ? 'No se pudo calcular lo que debe. Si tiene deuda, queda anotada en su historial y ya no se le cobra.' : null}
      {state.phase === 'ready' && state.periods.length === 0 ? 'No debe nada. ' : null}
      {state.phase === 'ready' && state.periods.length > 0 ? (
        <>
          Debe <strong>{formatPesos(state.total)}</strong> ({state.periods.map(formatPeriod).join(', ')}). Queda anotado en su historial y ya no se le cobra.{' '}
        </>
      ) : null}
      {state.phase === 'loading' ? null : ' Si vuelve, paga la reinscripción y el mes en que vuelve.'}
    </p>
  );
}
