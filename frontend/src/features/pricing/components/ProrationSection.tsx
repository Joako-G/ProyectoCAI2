import { useId, useState, type FormEvent } from 'react';
import { digitsOnly } from '../../../utils/input-limits';
import { useSaveAction } from '../hooks/useSaveAction';
import type { ProrationRule } from '../types/pricing';
import { validateProration, type ProrationValues } from '../utils/pricing-validation';
import { SaveFeedback } from './SaveFeedback';

interface ProrationSectionProps {
  rule: ProrationRule;
  canWrite: boolean;
  onSave: (rule: ProrationRule) => Promise<void>;
}

/** A day of the month has two digits and a percentage at most three. */
const MAX_DIGITS: Record<keyof ProrationValues, number> = { afterDay: 2, feePercent: 3 };

/** Proration of the monthly fees for members who join late in the month; the enrollment fee is never reduced. */
export function ProrationSection({ rule, canWrite, onSave }: ProrationSectionProps) {
  const [values, setValues] = useState<ProrationValues>({ afterDay: String(rule.afterDay), feePercent: String(rule.feePercent) });
  const [errors, setErrors] = useState<Partial<Record<keyof ProrationValues, string>>>({});
  const save = useSaveAction();
  const idPrefix = useId();

  function change(name: keyof ProrationValues, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.saving) return;
    const result = validateProration(values);
    setErrors(result.errors);
    if (result.rule) {
      const valid = result.rule;
      await save.run(() => onSave(valid), 'Prorrateo guardado.');
    }
  }

  function field(name: keyof ProrationValues, label: string) {
    const id = `${idPrefix}-${name}`;
    const error = errors[name];
    return (
      <div className="form-field">
        <label htmlFor={id} className="form-field__label">{label}</label>
        <input id={id} type="text" inputMode="numeric" autoComplete="off" value={values[name]} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} maxLength={MAX_DIGITS[name]} onChange={(event) => change(name, digitsOnly(event.target.value, MAX_DIGITS[name]))} />
        {error ? <p id={`${id}-error`} className="form-field__error">{error}</p> : null}
      </div>
    );
  }

  return (
    <section className="card pricing-section" aria-labelledby="pricing-proration-title">
      <h2 id="pricing-proration-title" className="pricing-section__title">Prorrateo para socios nuevos</h2>
      <p className="member-form__hint">
        Un socio nuevo que ingresa después del día indicado paga solo ese porcentaje de la cuota social y de cada
        cuota por actividad, porque va medio mes. La inscripción nunca se descuenta.
      </p>
      {canWrite ? (
        <form className="member-form" noValidate onSubmit={handleSubmit}>
          <div className="member-form__grid">
            {field('afterDay', 'Día a partir del cual se prorratea')}
            {field('feePercent', 'Porcentaje de la cuota')}
          </div>
          <SaveFeedback error={save.error} notice={save.notice} />
          <div className="member-form__actions">
            <button type="submit" className="button button--primary" disabled={save.saving}>{save.saving ? 'Guardando…' : 'Guardar prorrateo'}</button>
          </div>
        </form>
      ) : (
        <p>Después del día {rule.afterDay} se cobra el {rule.feePercent} % de la cuota social y de cada cuota por actividad.</p>
      )}
    </section>
  );
}
