import { useState } from 'react';
import type { Discipline } from '../../disciplines/types/discipline';
import { disciplineNames } from '../../disciplines/utils/discipline-labels';
import { formatPeriod } from '../../pricing/utils/pricing-format';
import type { MemberAccount } from '../types/payment';
import { conceptLabel } from '../utils/payment-format';

interface ActivityPausesProps {
  account: MemberAccount;
  disciplines: Discipline[];
  /** Failure of the last mark or undo, owned by the container so it survives the account re-read. */
  error?: string;
  /** Never rejects: the container reports its own failure through `error`. */
  onMark: (disciplineId: string) => Promise<void>;
  onUndo: (disciplineId: string) => Promise<void>;
}

/** The disciplines whose activity fee of the current month is owed and can still be marked, in the order of the account. */
export function markableDisciplineIds(account: MemberAccount): string[] {
  const month = account.asOf.slice(0, 7);
  return account.owed
    .filter((entry) => entry.period === month)
    .flatMap((entry) => entry.concepts.flatMap((concept) => (concept.kind === 'activityFee' ? [concept.disciplineId] : [])));
}

/**
 * A month without activity (the club agreement): a secretary marks, during the month itself, the disciplines the
 * member did not attend, so that month owes the social fee only. Only the current month is ever offered.
 */
export function ActivityPauses({ account, disciplines, error, onMark, onUndo }: ActivityPausesProps) {
  const month = account.asOf.slice(0, 7);
  const [confirming, setConfirming] = useState<string>();
  const [busy, setBusy] = useState(false);
  const nameOf = (disciplineId: string) => disciplineNames([disciplineId], disciplines)[0];

  async function run(action: () => Promise<void>) {
    setBusy(true);
    await action();
    setBusy(false);
    setConfirming(undefined);
  }

  return (
    <section className="card payments-section" aria-label="Sin actividad este mes">
      <h2 className="payments-section__title">Sin actividad este mes</h2>
      <p className="payments-meta">Si el socio no asistió a una disciplina en {formatPeriod(month)}, ese mes paga solo la cuota social.</p>
      <ul className="payments-pauses">
        {markableDisciplineIds(account).map((disciplineId) => (
          <li key={`mark:${disciplineId}`} className="payments-pause">
            <span>{conceptLabel({ kind: 'activityFee', period: month, disciplineId }, disciplines)}</span>
            {confirming === disciplineId ? (
              <div className="payments-pause__confirm" role="alertdialog" aria-label="Confirmar sin actividad">
                <p>¿Marcar {nameOf(disciplineId)} sin actividad en {formatPeriod(month)}? Ese mes pagará solo la cuota social.</p>
                <button type="button" className="button button--primary" disabled={busy} onClick={() => void run(() => onMark(disciplineId))}>Confirmar</button>
                <button type="button" className="button button--secondary" disabled={busy} onClick={() => setConfirming(undefined)}>Cancelar</button>
              </div>
            ) : (
              <button
                type="button"
                className="button button--secondary"
                aria-label={`Sin actividad este mes: ${nameOf(disciplineId)}`}
                disabled={busy}
                onClick={() => setConfirming(disciplineId)}
              >
                Sin actividad este mes
              </button>
            )}
          </li>
        ))}
        {account.activityPauses.filter((pause) => pause.period === month).map(({ disciplineId }) => (
          <li key={`marked:${disciplineId}`} className="payments-pause">
            <span>{nameOf(disciplineId)}: <strong>Sin actividad (mes actual)</strong></span>
            <button
              type="button"
              className="button button--secondary"
              aria-label={`Deshacer sin actividad: ${nameOf(disciplineId)}`}
              disabled={busy}
              onClick={() => void run(() => onUndo(disciplineId))}
            >
              Deshacer
            </button>
          </li>
        ))}
      </ul>
      {error ? <p className="form-alert" role="alert">{error}</p> : null}
    </section>
  );
}
