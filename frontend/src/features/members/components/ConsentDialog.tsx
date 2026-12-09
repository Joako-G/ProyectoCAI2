import { useState, type FormEvent } from 'react';
import { emptyConsentDraft, validateConsentDraft, type ConsentDraft } from '../consent/consent-draft';
import type { ConsentInput } from '../types/member';
import { ConsentFields } from './ConsentFields';
import { ModalDialog } from './ModalDialog';

interface ConsentDialogProps {
  memberName: string;
  today: string;
  saving: boolean;
  /** Error from the last attempt (shown inside the dialog). */
  error?: string;
  onCancel: () => void;
  onConfirm: (input: ConsentInput) => void;
}

/** Records the consent of a member that has none: the same two options as the registration. */
export function ConsentDialog({ memberName, today, saving, error, onCancel, onConfirm }: ConsentDialogProps) {
  const [draft, setDraft] = useState<ConsentDraft>(() => emptyConsentDraft(today));
  const [draftError, setDraftError] = useState<string>();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const { error: invalid, input } = validateConsentDraft(draft, today);
    setDraftError(invalid);
    if (input) onConfirm(input);
  }

  return (
    <ModalDialog
      title={`Registrar consentimiento de ${memberName}`}
      description="Registrá cómo el socio presta su consentimiento para el tratamiento de sus datos personales. No se puede cambiar una vez registrado."
      size="wide"
      busy={saving}
      onClose={onCancel}
    >
      <form className="modal__form" noValidate onSubmit={handleSubmit}>
        {error ? (
          <p className="form-alert" role="alert">
            {error}
          </p>
        ) : null}
        <ConsentFields
          value={draft}
          today={today}
          error={draftError}
          disabled={saving}
          onChange={(next) => {
            setDraft(next);
            setDraftError(undefined);
          }}
        />
        <div className="modal__actions">
          <button type="submit" className="button button--primary" disabled={saving}>
            {saving ? 'Registrando…' : 'Registrar consentimiento'}
          </button>
          <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>
            Cancelar
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
