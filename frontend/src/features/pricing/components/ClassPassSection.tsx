import { useId, useState, type FormEvent } from 'react';
import { digitsOnly } from '../../../utils/input-limits';
import { useSaveAction } from '../hooks/useSaveAction';
import type { ClassPassRule } from '../types/pricing';
import { validateClassPass, type ClassPassValues } from '../utils/pricing-validation';
import { SaveFeedback } from './SaveFeedback';

interface ClassPassSectionProps {
  rule: ClassPassRule;
  canWrite: boolean;
  onSave: (rule: ClassPassRule) => Promise<void>;
}

/** A number of days has at most two digits and a percentage at most three. */
const MAX_DIGITS: Record<keyof ClassPassValues, number> = { lastDays: 2, disciplinePercent: 3 };

/** Enrolling by class (new members at the end of the month): when it is offered and how each class is split. */
export function ClassPassSection({ rule, canWrite, onSave }: ClassPassSectionProps) {
  const [values, setValues] = useState<ClassPassValues>({ lastDays: String(rule.lastDays), disciplinePercent: String(rule.disciplinePercent) });
  const [errors, setErrors] = useState<Partial<Record<keyof ClassPassValues, string>>>({});
  const save = useSaveAction();
  const idPrefix = useId();

  function change(name: keyof ClassPassValues, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.saving) return;
    const result = validateClassPass(values);
    setErrors(result.errors);
    if (result.rule) {
      const valid = result.rule;
      await save.run(() => onSave(valid), 'Inscripción por clase guardada.');
    }
  }

  function field(name: keyof ClassPassValues, label: string) {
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
    <section className="card pricing-section" aria-labelledby="pricing-class-pass-title">
      <h2 id="pricing-class-pass-title" className="pricing-section__title">Inscripción por clase</h2>
      <p className="member-form__hint">
        En los últimos días del mes, a un socio nuevo se le puede cobrar la inscripción y las clases a las que va a
        asistir, en lugar de las cuotas de ese mes. De cada clase, el porcentaje indicado es de la disciplina y el resto
        del club. El precio de la clase se carga en la tarifa; sin precio, la opción no aparece.
      </p>
      {canWrite ? (
        <form className="member-form" noValidate onSubmit={handleSubmit}>
          <div className="member-form__grid">
            {field('lastDays', 'Últimos días del mes en que se ofrece')}
            {field('disciplinePercent', 'Porcentaje para la disciplina')}
          </div>
          <SaveFeedback error={save.error} notice={save.notice} />
          <div className="member-form__actions">
            <button type="submit" className="button button--primary" disabled={save.saving}>{save.saving ? 'Guardando…' : 'Guardar inscripción por clase'}</button>
          </div>
        </form>
      ) : (
        <p>Se ofrece en los últimos {rule.lastDays} días del mes. El {rule.disciplinePercent} % de cada clase es para la disciplina.</p>
      )}
    </section>
  );
}
