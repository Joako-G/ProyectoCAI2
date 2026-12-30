import { useId, useState, type FormEvent } from 'react';
import { digitsOnly } from '../../../utils/input-limits';
import { useSaveAction } from '../hooks/useSaveAction';
import { validateDeregistrationThreshold } from '../utils/pricing-validation';
import { SaveFeedback } from './SaveFeedback';

interface DeregistrationSectionProps {
  months: number;
  canWrite: boolean;
  onSave: (months: number) => Promise<void>;
}

/** A number of months has at most two digits. */
const MAX_DIGITS = 2;

/** Unpaid months, already due, from which a member is deregistered. */
export function DeregistrationSection({ months, canWrite, onSave }: DeregistrationSectionProps) {
  const [value, setValue] = useState(String(months));
  const [error, setError] = useState<string>();
  const save = useSaveAction();
  const id = useId();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.saving) return;
    const result = validateDeregistrationThreshold(value);
    setError(result.error);
    if (result.months !== undefined) {
      const valid = result.months;
      await save.run(() => onSave(valid), 'Baja por falta de pago guardada.');
    }
  }

  return (
    <section className="card pricing-section" aria-labelledby="pricing-deregistration-title">
      <h2 id="pricing-deregistration-title" className="pricing-section__title">Baja por falta de pago</h2>
      <p className="member-form__hint">
        Una cuota cuenta como vencida desde el día siguiente al último día sin recargo.
        El socio con esa cantidad de meses vencidos sin pagar, o más, pasa a inactivo en la revisión diaria:
        la deuda queda en su historial y ya no se le cobra. Si vuelve, paga la reinscripción y el mes.
        Bajar la cantidad puede dar de baja a varios socios en la próxima revisión.
      </p>
      {canWrite ? (
        <form className="member-form" noValidate onSubmit={handleSubmit}>
          <div className="member-form__grid">
            <div className="form-field">
              <label htmlFor={id} className="form-field__label">Meses vencidos sin pagar para la baja</label>
              <input id={id} type="text" inputMode="numeric" autoComplete="off" value={value} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} maxLength={MAX_DIGITS} onChange={(event) => { setValue(digitsOnly(event.target.value, MAX_DIGITS)); setError(undefined); }} />
              {error ? <p id={`${id}-error`} className="form-field__error">{error}</p> : null}
            </div>
          </div>
          <SaveFeedback error={save.error} notice={save.notice} />
          <div className="member-form__actions">
            <button type="submit" className="button button--primary" disabled={save.saving}>{save.saving ? 'Guardando…' : 'Guardar baja por falta de pago'}</button>
          </div>
        </form>
      ) : (
        <p>Se da de baja con {months} {months === 1 ? 'mes vencido' : 'meses vencidos'} sin pagar.</p>
      )}
    </section>
  );
}
