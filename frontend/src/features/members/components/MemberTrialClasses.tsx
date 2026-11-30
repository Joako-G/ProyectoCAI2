import { ReceiptPdfLink } from '../../payments/components/ReceiptPdfLink';
import { trialClassReceiptPdfUrl } from '../../payments/services/trial-classes-api';
import { formatPesos } from '../../pricing/utils/pricing-format';
import { useMemberTrialClasses } from '../hooks/useMemberTrialClasses';
import { formatIsoDate } from '../utils/member-format';

/**
 * Read-only list of the trial classes taken under the member's DNI, shown under the payment history. A trial class
 * is not a payment of the member, so it lives apart. Hidden while loading and when there are none, so a member
 * who never took one sees nothing; a failed read shows one short line and never blocks the record. Rendered only
 * for users with `payments:read`.
 */
export function MemberTrialClasses({ dni }: { dni: string }) {
  const state = useMemberTrialClasses(dni);

  if (state.phase === 'loading' || (state.phase === 'ready' && state.trialClasses.length === 0)) return null;

  return (
    <section className="card member-card" aria-label="Clases de prueba">
      <h3 className="member-card__title">Clases de prueba</h3>

      {state.phase === 'error' ? <p className="member-card__note member-card__note--error">{state.message}</p> : null}
      {state.phase === 'ready' ? (
        <div className="desk-card__scroll">
          <table className="members-table members-table--stack">
            <caption className="visually-hidden">Clases de prueba del socio</caption>
            <thead>
              <tr className="table-head">
                <th scope="col">Fecha</th>
                <th scope="col">Disciplina</th>
                <th scope="col">Profesor</th>
                <th scope="col">Importe</th>
                <th scope="col">Estado</th>
                <th scope="col">Recibo</th>
              </tr>
            </thead>
            <tbody>
              {[...state.trialClasses].sort((a, b) => b.date.localeCompare(a.date) || b.receiptNumber - a.receiptNumber).map((trialClass) => (
                <tr key={trialClass.id}>
                  <td className="members-table__mono" data-label="Fecha">{formatIsoDate(trialClass.date)}</td>
                  <td data-label="Disciplina">{trialClass.disciplineName}</td>
                  <td data-label="Profesor">{trialClass.teacherName}</td>
                  <td data-label="Importe">{formatPesos(trialClass.amount)}</td>
                  <td data-label="Estado">
                    {trialClass.annulment ? 'Anulada' : 'Vigente'}
                    {trialClass.annulment ? <p className="payments-meta">Motivo: {trialClass.annulment.reason}</p> : null}
                  </td>
                  <td data-label="Recibo">
                    <ReceiptPdfLink href={trialClassReceiptPdfUrl(trialClass.id)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
