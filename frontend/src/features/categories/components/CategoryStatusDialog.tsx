import { ModalDialog } from '../../members/components/ModalDialog';

interface CategoryStatusDialogProps {
  action: 'deactivate' | 'reactivate';
  categoryName: string;
  saving: boolean;
  /** Error from the last attempt (shown inside the dialog). */
  error?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

const COPY = {
  deactivate: {
    title: 'Dar de baja',
    // What the secretaries need to know before clicking: nobody gets recategorised behind their back.
    description: 'La categoría no se elimina y los socios que la tienen la conservan. Queda inactiva: deja de ofrecerse al dar de alta o editar un socio, y se puede reactivar.',
    confirm: 'Confirmar baja',
    busy: 'Dando de baja…',
    tone: 'danger',
  },
  reactivate: {
    title: 'Reactivar',
    description: 'La categoría vuelve a ofrecerse al dar de alta o editar un socio y se quita la fecha de baja anterior.',
    confirm: 'Confirmar reactivación',
    busy: 'Reactivando…',
    tone: 'primary',
  },
} as const;

/** Confirmation before retiring or restoring a category (focus handling lives in `ModalDialog`). */
export function CategoryStatusDialog({ action, categoryName, saving, error, onConfirm, onCancel }: CategoryStatusDialogProps) {
  const copy = COPY[action];
  return (
    <ModalDialog role="alertdialog" title={`${copy.title} ${categoryName}`} description={copy.description} busy={saving} onClose={onCancel}>
      {error ? <p className="form-alert" role="alert">{error}</p> : null}
      <div className="modal__actions">
        <button type="button" className={`button button--${copy.tone}`} disabled={saving} onClick={onConfirm}>
          {saving ? copy.busy : copy.confirm}
        </button>
        <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </ModalDialog>
  );
}
