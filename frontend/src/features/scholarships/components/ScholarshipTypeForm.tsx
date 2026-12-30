import { useId, useState, type FormEvent } from 'react';
import { digitsOnly } from '../../../utils/input-limits';
import { ModalDialog } from '../../members/components/ModalDialog';
import type { BenefitConcept, Coverage, ScholarshipType, ScholarshipTypeInput } from '../types/scholarship';
import { CONCEPTS } from '../utils/scholarship-format';
import { formOf, maxDigits, MAX_NAME_LENGTH, validateScholarshipType, type DurationChoice, type ScholarshipTypeErrors } from '../utils/scholarship-validation';

interface ScholarshipTypeFormProps {
  /** The kind being edited; absent creates one. */
  type?: ScholarshipType;
  saving: boolean;
  submitError?: string;
  onSubmit: (input: ScholarshipTypeInput) => void;
  onCancel: () => void;
}

const DURATIONS: ReadonlyArray<{ value: DurationChoice; label: string }> = [
  { value: '1', label: 'Mensual' },
  { value: '6', label: 'Semestral' },
  { value: '12', label: 'Anual' },
  { value: 'none', label: 'Sin vencimiento' },
  { value: 'other', label: 'Otra cantidad de meses' },
];

/** What a kind of scholarship covers, how long it lasts and whether the rest takes the late surcharge. */
export function ScholarshipTypeForm({ type, saving, submitError, onSubmit, onCancel }: ScholarshipTypeFormProps) {
  const [form, setForm] = useState(() => formOf(type));
  const [errors, setErrors] = useState<ScholarshipTypeErrors>({});
  const id = useId();
  const activity = form.coverage.activityFee;
  const surchargeIdle = activity.kind === 'percent' && Number(activity.value) === 100;

  const setCoverage = (key: BenefitConcept, change: Partial<{ kind: Coverage['kind']; value: string }>) =>
    setForm((current) => ({ ...current, coverage: { ...current.coverage, [key]: { ...current.coverage[key], ...change } } }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = validateScholarshipType(form);
    setErrors(result.errors);
    if (result.input) onSubmit(result.input);
  }

  const errorText = (key: keyof ScholarshipTypeErrors) => (errors[key] ? <p id={`${id}-${key}-error`} className="form-field__error">{errors[key]}</p> : null);
  const invalid = (key: keyof ScholarshipTypeErrors) => ({
    'aria-invalid': errors[key] ? (true as const) : undefined,
    'aria-describedby': errors[key] ? `${id}-${key}-error` : undefined,
  });

  return (
    <ModalDialog
      title={type ? 'Editar beca' : 'Nueva beca'}
      description={type ? 'Los cambios valen para las próximas becas. Las que ya se otorgaron siguen como estaban.' : 'Indicá qué deja de pagar el socio becado.'}
      busy={saving}
      onClose={onCancel}
    >
      <form className="form scholarship-form" noValidate onSubmit={submit}>
        {submitError ? <p className="form-alert" role="alert">{submitError}</p> : null}
        <div className="form-field">
          <label htmlFor={`${id}-name`} className="form-field__label">Nombre</label>
          <input id={`${id}-name`} type="text" autoComplete="off" maxLength={MAX_NAME_LENGTH} placeholder="Por ejemplo: Media beca" value={form.name} {...invalid('name')} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          {errorText('name')}
        </div>

        <fieldset className="scholarship-form__coverage">
          <legend className="form-field__label">Qué cubre</legend>
          {CONCEPTS.map(({ key, label }) => (
            <div key={key} className="form-field">
              <div className="scholarship-form__row">
                <label htmlFor={`${id}-${key}`} className="scholarship-form__concept">{label}</label>
                <input
                  id={`${id}-${key}`}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={form.coverage[key].value}
                  {...invalid(key)}
                  onChange={(event) => setCoverage(key, { value: digitsOnly(event.target.value, maxDigits(form.coverage[key].kind)) })}
                />
                {/* A percentage and an amount are different numbers, so changing one for the other starts empty. */}
                <select
                  aria-label={`Cómo se cubre: ${label}`}
                  value={form.coverage[key].kind}
                  onChange={(event) => setCoverage(key, { kind: event.target.value as Coverage['kind'], value: '' })}
                >
                  <option value="percent">por ciento</option>
                  <option value="amount">pesos fijos</option>
                </select>
              </div>
              {errorText(key)}
            </div>
          ))}
          {errorText('coverage')}
        </fieldset>

        <div className="form-field">
          <label htmlFor={`${id}-duration`} className="form-field__label">Vencimiento</label>
          <select id={`${id}-duration`} value={form.duration} onChange={(event) => setForm({ ...form, duration: event.target.value as DurationChoice })}>
            {DURATIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        {form.duration === 'other' ? (
          <div className="form-field">
            <label htmlFor={`${id}-months`} className="form-field__label">Cantidad de meses</label>
            <input id={`${id}-months`} type="text" inputMode="numeric" autoComplete="off" value={form.months} {...invalid('months')} onChange={(event) => setForm({ ...form, months: digitsOnly(event.target.value, 3) })} />
            {errorText('months')}
          </div>
        ) : null}

        <div className="form-field">
          <label className="payments-check scholarship-form__check">
            <input type="checkbox" checked={form.surcharge} onChange={(event) => setForm({ ...form, surcharge: event.target.checked })} />
            Cobrar recargo si paga tarde
          </label>
          <p className="form-field__hint">
            {surchargeIdle
              ? 'Con la cuota de actividad cubierta al 100 % nunca hay recargo: no queda nada para pagar tarde.'
              : 'Se aplica cuando al socio le queda una parte de la cuota de actividad para pagar.'}
          </p>
        </div>

        <div className="modal__actions">
          <button type="submit" className="button button--primary" disabled={saving}>{saving ? 'Guardando…' : type ? 'Guardar cambios' : 'Crear beca'}</button>
          <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>Cancelar</button>
        </div>
      </form>
    </ModalDialog>
  );
}
