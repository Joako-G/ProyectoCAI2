import { ModalDialog } from '../../members/components/ModalDialog';
import { formatIsoDate } from '../../members/utils/member-format';
import { useStandingHistory } from '../hooks/useStandingHistory';
import { changeLabel, HISTORY_ERROR_MESSAGE } from '../utils/standing-format';

interface StandingHistoryDialogProps {
  memberId: string;
  memberName: string;
  onClose: () => void;
}

/** The changes of standing of one member, newest first: the date of the run that saw each one and from → to. */
export function StandingHistoryDialog({ memberId, memberName, onClose }: StandingHistoryDialogProps) {
  const state = useStandingHistory(memberId);
  return (
    <ModalDialog title={`Historial de ${memberName}`} description="Cada cambio de estado de la cuenta, del más reciente al más antiguo." onClose={onClose}>
      {state.phase === 'loading' ? <p className="members-page__notice" role="status">Cargando el historial…</p> : null}
      {state.phase === 'error' ? <p className="form-alert" role="alert">{HISTORY_ERROR_MESSAGE}</p> : null}
      {state.phase === 'ready' && state.history.length === 0 ? <p className="members-page__notice">Todavía no hay cambios registrados.</p> : null}
      {state.phase === 'ready' && state.history.length > 0 ? (
        <table className="members-table">
          <caption className="visually-hidden">Cambios de estado de {memberName}</caption>
          <thead>
            <tr className="table-head"><th scope="col">Fecha</th><th scope="col">Cambio</th></tr>
          </thead>
          <tbody>
            {state.history.map((change) => (
              <tr key={`${change.recordedAt}-${change.to}`}>
                <td>{formatIsoDate(change.on)}</td>
                <td>{changeLabel(change.from, change.to)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <div className="modal__actions">
        <button type="button" className="button button--secondary" onClick={onClose}>Cerrar</button>
      </div>
    </ModalDialog>
  );
}
