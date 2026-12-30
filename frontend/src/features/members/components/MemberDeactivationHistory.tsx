import type { ChargeLine } from '../../payments/types/payment';
import { formatPeriod, formatPesos } from '../../pricing/utils/pricing-format';
import { useMemberAccountStanding } from '../hooks/useMemberAccountStanding';
import { formatIsoDate } from '../utils/member-format';

/** The debt month by month, oldest first: the surcharge is part of its month. */
function monthTotals(lines: readonly ChargeLine[]): Array<[period: string, amount: number]> {
  const totals = new Map<string, number>();
  for (const line of lines) totals.set(line.period, (totals.get(line.period) ?? 0) + line.amount);
  return [...totals].sort(([a], [b]) => a.localeCompare(b));
}

/**
 * The times the member was deactivated and the debt each one ended, kept for good even after they register again.
 * Shows nothing for a member who was never deactivated. Rendered only for users with `payments:read`.
 */
export function MemberDeactivationHistory({ memberId }: { memberId: string }) {
  const state = useMemberAccountStanding(memberId);
  const deactivations = state.phase === 'ready' ? (state.account.deactivations ?? []) : [];
  if (state.phase === 'error') {
    return (
      <section className="card member-card" aria-label="Historial de bajas">
        <h3 className="member-card__title">Historial de bajas</h3>
        <p className="member-card__note member-card__note--error">No se pudo leer el historial de bajas.</p>
      </section>
    );
  }
  if (deactivations.length === 0) return null;

  return (
    <section className="card member-card" aria-label="Historial de bajas">
      <h3 className="member-card__title">Historial de bajas</h3>
      <p className="member-card__note">La deuda anotada acá ya no se cobra y no suma en la recaudación.</p>
      <table className="members-table members-table--stack">
        <caption className="visually-hidden">Bajas del socio</caption>
        <thead>
          <tr className="table-head">
            <th scope="col">Baja</th>
            <th scope="col">Motivo</th>
            <th scope="col">Meses sin pagar</th>
            <th scope="col">Deuda no cobrada</th>
            <th scope="col">Volvió</th>
          </tr>
        </thead>
        <tbody>
          {deactivations.map((entry, index) => (
            <tr key={`${entry.on}-${index}`}>
              <td className="members-table__mono" data-label="Baja">{formatIsoDate(entry.on)}</td>
              <td data-label="Motivo">{entry.reason || '—'}</td>
              <td data-label="Meses sin pagar">
                {entry.lines.length === 0 ? (
                  'Ninguno'
                ) : (
                  <ul className="member-payment-lines">
                    {monthTotals(entry.lines).map(([period, amount]) => (
                      <li key={period}>{formatPeriod(period)}: {formatPesos(amount)}</li>
                    ))}
                  </ul>
                )}
              </td>
              <td data-label="Deuda no cobrada">{formatPesos(entry.total)}</td>
              <td className="members-table__mono" data-label="Volvió">{entry.returnedOn ? formatIsoDate(entry.returnedOn) : 'Todavía no'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
