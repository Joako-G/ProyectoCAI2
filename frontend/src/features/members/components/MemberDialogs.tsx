import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ModalDialog } from './ModalDialog';

interface DialogProps {
  memberName: string;
  saving: boolean;
  /** Error from the last attempt (shown inside the dialog). */
  error?: string;
  onCancel: () => void;
}

interface DeactivateDialogProps extends DialogProps {
  /** What the member owes and what becomes of it, for users who may see accounts. */
  debt?: ReactNode;
  onConfirm: (reason: string) => void;
}

interface ReactivateDialogProps extends DialogProps {
  /** `mistake`: the deactivation should not have happened, so the member goes back to how they were. */
  onConfirm: (mistake: boolean) => void;
}

/** Asks for the deactivation reason (required) before confirming the logical removal. */
export function DeactivateDialog({ memberName, saving, error, debt, onConfirm, onCancel }: DeactivateDialogProps) {
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string>();
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const errorId = useId();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError('Ingresá el motivo de la baja.');
      reasonRef.current?.focus();
      return;
    }
    onConfirm(trimmed);
  }

  return (
    <ModalDialog
      title={`Dar de baja a ${memberName}`}
      description="El socio no se elimina: queda inactivo con la fecha y el motivo, y se puede reactivar."
      busy={saving}
      onClose={onCancel}
    >
      <form className="modal__form" noValidate onSubmit={handleSubmit}>
        {error ? (
          <p className="form-alert" role="alert">
            {error}
          </p>
        ) : null}
        {debt}
        <div className="form-field">
          <label htmlFor={`${errorId}-reason`} className="form-field__label">
            Motivo de la baja
          </label>
          <textarea
            id={`${errorId}-reason`}
            ref={reasonRef}
            rows={3}
            required
            value={reason}
            aria-invalid={reasonError ? true : undefined}
            aria-describedby={reasonError ? errorId : undefined}
            onChange={(event) => {
              setReason(event.target.value);
              setReasonError(undefined);
            }}
          />
          {reasonError ? (
            <p id={errorId} className="form-field__error">
              {reasonError}
            </p>
          ) : null}
        </div>
        <div className="modal__actions">
          <button type="submit" className="button button--danger" disabled={saving}>
            {saving ? 'Dando de baja…' : 'Confirmar baja'}
          </button>
          <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>
            Cancelar
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

/** Confirms that a member comes back, or that deactivating them was a mistake. */
export function ReactivateDialog({ memberName, saving, error, onConfirm, onCancel }: ReactivateDialogProps) {
  const [mistake, setMistake] = useState(false);
  return (
    <ModalDialog
      role="alertdialog"
      title={`Reactivar a ${memberName}`}
      description="Para volver paga la reinscripción, la cuota social y la cuota de cada disciplina del mes, desde Cobros. La deuda anterior no se cobra: queda en el historial de bajas."
      busy={saving}
      onClose={onCancel}
    >
      {error ? (
        <p className="form-alert" role="alert">
          {error}
        </p>
      ) : null}
      <label className="payments-check">
        <input type="checkbox" checked={mistake} disabled={saving} onChange={(event) => setMistake(event.target.checked)} />
        La baja fue un error
      </label>
      {mistake ? <p className="deactivation-debt" role="status">Queda como estaba antes de la baja: no paga la reinscripción y, si tenía deuda, la vuelve a deber.</p> : null}
      <div className="modal__actions">
        <button type="button" className="button button--primary" disabled={saving} onClick={() => onConfirm(mistake)}>
          {saving ? 'Reactivando…' : 'Confirmar reactivación'}
        </button>
        <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </ModalDialog>
  );
}
