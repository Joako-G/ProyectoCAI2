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
  onMark: (disciplineId: string, period: string) => Promise<void>;
  onUndo: (disciplineId: string, period: string) => Promise<void>;
}

/** One activity fee the member still owes: the discipline and the month it belongs to. */
export interface MarkableFee {
  disciplineId: string;
  period: string;
}

/**
 * Every activity fee the member still owes, oldest month first, in the order of the account. Each one can be
 * waived as a month without activity, the running month and earlier owed ones alike.
 */
export function markableFees(account: MemberAccount): MarkableFee[] {
  return account.owed.flatMap((entry) =>
    entry.concepts.flatMap((concept) => (concept.kind === 'activityFee' ? [{ disciplineId: concept.disciplineId, period: entry.period }] : [])),
  );
}

/**
 * The marks that can still be taken back: those of a month that still owes something, plus those made today.
 * Undoing brings the activity fee back, so once the member has settled that month and gone, the mark is final and
 * the action is not offered. The day of the mark is the exception, because a mark can settle its own month on the
 * spot, when only that fee was left, and a mis-click would otherwise be unfixable. Mirrors `undoActivityPause`.
 */
export function undoableMarks(account: MemberAccount): MemberAccount['activityPauses'] {
  const owedMonths = new Set(account.owed.map((entry) => entry.period));
  return account.activityPauses.filter((pause) => owedMonths.has(pause.period) || pause.markedOn === account.asOf);
}

/**
 * A month without activity (the club agreement): a secretary marks the disciplines the member did not attend, so
 * that month owes the social fee only. The secretary decides and presses; the system never infers absence. A month
 * can be marked while its fee is still owed, because the absence is usually told at the counter, months later.
 */
export function ActivityPauses({ account, disciplines, error, onMark, onUndo }: ActivityPausesProps) {
  const currentMonth = account.asOf.slice(0, 7);
  const [confirming, setConfirming] = useState<string>();
  const [busy, setBusy] = useState(false);
  const nameOf = (disciplineId: string) => disciplineNames([disciplineId], disciplines)[0];
  // "este mes" reads better than the date for the running month, which is still the usual case at the counter.
  const whenOf = (period: string) => (period === currentMonth ? 'este mes' : `en ${formatPeriod(period)}`);
  const markedWhenOf = (period: string) => (period === currentMonth ? 'mes actual' : formatPeriod(period));
  const keyOf = (fee: MarkableFee) => `${fee.period}:${fee.disciplineId}`;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    await action();
    setBusy(false);
    setConfirming(undefined);
  }

  return (
    <section className="card payments-section" aria-label="Sin actividad">
      <h2 className="payments-section__title">Sin actividad</h2>
      <p className="payments-meta">Si el socio no asistió a una disciplina en un mes que adeuda, ese mes paga solo la cuota social.</p>
      <ul className="payments-pauses">
        {markableFees(account).map((fee) => (
          <li key={`mark:${keyOf(fee)}`} className="payments-pause">
            <span>{conceptLabel({ kind: 'activityFee', period: fee.period, disciplineId: fee.disciplineId }, disciplines)}</span>
            {confirming === keyOf(fee) ? (
              <div className="payments-pause__confirm" role="alertdialog" aria-label="Confirmar sin actividad">
                <p>¿Marcar {nameOf(fee.disciplineId)} sin actividad en {formatPeriod(fee.period)}? Ese mes pagará solo la cuota social.</p>
                <button type="button" className="button button--primary" disabled={busy} onClick={() => void run(() => onMark(fee.disciplineId, fee.period))}>Confirmar</button>
                <button type="button" className="button button--secondary" disabled={busy} onClick={() => setConfirming(undefined)}>Cancelar</button>
              </div>
            ) : (
              <button
                type="button"
                className="button button--secondary"
                aria-label={`Sin actividad ${whenOf(fee.period)}: ${nameOf(fee.disciplineId)}`}
                disabled={busy}
                onClick={() => setConfirming(keyOf(fee))}
              >
                Sin actividad {whenOf(fee.period)}
              </button>
            )}
          </li>
        ))}
        {undoableMarks(account).map(({ disciplineId, period }) => (
          <li key={`marked:${period}:${disciplineId}`} className="payments-pause">
            <span>{nameOf(disciplineId)}: <strong>Sin actividad ({markedWhenOf(period)})</strong></span>
            <button
              type="button"
              className="button button--secondary"
              aria-label={`Deshacer sin actividad ${whenOf(period)}: ${nameOf(disciplineId)}`}
              disabled={busy}
              onClick={() => void run(() => onUndo(disciplineId, period))}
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
