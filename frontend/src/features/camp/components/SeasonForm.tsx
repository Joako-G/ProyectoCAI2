import { useId, useState, type FormEvent } from 'react';
import { digitsOnly, MONEY_INPUT_MAX_LENGTH, moneyChars } from '../../../utils/input-limits';
import type { SeasonSaveState } from '../hooks/useCampSeason';
import type { CampSeason } from '../types/camp';
import { toFormValues, validateSeasonForm, type SeasonFormErrors } from '../utils/camp-validation';

interface SeasonFormProps {
  season: CampSeason;
  canManage: boolean;
  save: SeasonSaveState;
  onSubmit: (season: CampSeason) => void;
}

type FieldKind = 'date' | 'money' | 'percent';

const GROUPS: ReadonlyArray<{ legend: string; fields: ReadonlyArray<{ name: keyof CampSeason; label: string; kind: FieldKind }> }> = [
  {
    legend: 'Temporada',
    fields: [
      { name: 'startDate', label: 'Inicio de la temporada', kind: 'date' },
      { name: 'endDate', label: 'Fin de la temporada', kind: 'date' },
    ],
  },
  {
    legend: 'Precios',
    fields: [
      { name: 'weekPrice', label: 'Semana', kind: 'money' },
      { name: 'fortnightPrice', label: 'Quincena', kind: 'money' },
      { name: 'monthPrice', label: 'Mes completo', kind: 'money' },
    ],
  },
  {
    legend: 'Descuentos',
    fields: [
      { name: 'memberDiscountAmount', label: 'Descuento para socios', kind: 'money' },
      { name: 'agreementDiscountPercent', label: 'Descuento del Colegio de Arquitectos (%)', kind: 'percent' },
      { name: 'cashDiscountAmount', label: 'Descuento por pago en efectivo', kind: 'money' },
    ],
  },
];

const CLEAN: Record<FieldKind, (value: string) => string> = {
  date: (value) => value,
  money: moneyChars,
  percent: (value) => digitsOnly(value, 3),
};

/** Season dates, prices and discounts. Validates on submit and reports the season through `onSubmit`. */
export function SeasonForm({ season, canManage, save, onSubmit }: SeasonFormProps) {
  const [values, setValues] = useState(() => toFormValues(season));
  const [errors, setErrors] = useState<SeasonFormErrors>({});
  const idPrefix = useId();

  function change(name: keyof CampSeason, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.saving) return;
    const result = validateSeasonForm(values);
    setErrors(result.errors);
    if (result.season) onSubmit(result.season);
  }

  return (
    <form className="member-form member-form--desk" noValidate onSubmit={handleSubmit}>
      {GROUPS.map(({ legend, fields }) => (
        <fieldset key={legend} className="member-form__section" disabled={!canManage}>
          <legend className="member-form__legend">{legend}</legend>
          <div className="member-form__grid">
            {fields.map(({ name, label, kind }) => {
              const id = `${idPrefix}-${name}`;
              const error = errors[name];
              return (
                <div className="form-field" key={name}>
                  <label htmlFor={id} className="form-field__label">{label}</label>
                  <input
                    id={id}
                    type={kind === 'date' ? 'date' : 'text'}
                    inputMode={kind === 'date' ? undefined : 'numeric'}
                    autoComplete="off"
                    maxLength={kind === 'money' ? MONEY_INPUT_MAX_LENGTH : undefined}
                    value={values[name]}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${id}-error` : undefined}
                    onChange={(event) => change(name, CLEAN[kind](event.target.value))}
                  />
                  {error ? <p id={`${id}-error`} className="form-field__error">{error}</p> : null}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
      <p className="member-form__hint">Cada inscripción admite un solo descuento: no se suman.</p>
      {save.error ? <p className="form-alert" role="alert">{save.error}</p> : null}
      {save.saved ? <p className="pricing-notice" role="status">Temporada guardada.</p> : null}
      {canManage ? (
        <div className="member-form__actions">
          <button type="submit" className="button button--primary" disabled={save.saving}>{save.saving ? 'Guardando…' : 'Guardar temporada'}</button>
        </div>
      ) : null}
    </form>
  );
}
