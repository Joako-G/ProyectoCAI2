import { useId, useState, type FormEvent } from 'react';
import { digitsOnly } from '../../../utils/input-limits';
import { ModalDialog } from '../../members/components/ModalDialog';
import type { FieldErrors } from '../../members/utils/member-validation';
import type { Discipline } from '../../disciplines/types/discipline';
import { disciplineOptionLabel } from '../../disciplines/utils/discipline-labels';
import type { Category, CategoryInput } from '../types/category';
import { MAX_NAME_LENGTH, validateCategoryForm, type CategoryFormValues } from '../utils/category-validation';

interface CategoryFormProps {
  mode: 'create' | 'edit';
  initialValues: CategoryFormValues;
  /** The disciplines it may belong to: the active ones, plus the one it already has. */
  disciplines: readonly Discipline[];
  /** The other categories, to refuse a repeated name or age within a discipline before sending it. */
  others: readonly Category[];
  /** The status of the category being edited; a new one is active. */
  status?: Category['status'];
  saving: boolean;
  /** Errors reported by the backend, keyed like the form fields. */
  fieldErrors?: FieldErrors;
  /** General error that does not belong to a single field, such as a duplicated name. */
  submitError?: string;
  onSubmit: (input: CategoryInput) => void;
  onCancel: () => void;
}

interface FieldProps {
  name: string;
  label: string;
  value: string;
  error?: string;
  hint?: string;
  inputMode?: 'numeric';
  maxLength?: number;
  placeholder?: string;
  onChange: (value: string) => void;
}

function Field({ name, label, value, error, hint, inputMode, maxLength, placeholder, onChange }: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const described = [error ? errorId : undefined, hint ? hintId : undefined].filter(Boolean).join(' ');
  return (
    <div className="form-field">
      <label htmlFor={id} className="form-field__label">{label}</label>
      <input
        id={id}
        name={name}
        type="text"
        autoComplete="off"
        inputMode={inputMode}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={described || undefined}
        onChange={(event) => onChange(inputMode === 'numeric' ? digitsOnly(event.target.value, maxLength ?? 3) : event.target.value)}
      />
      {hint ? <p id={hintId} className="form-field__hint">{hint}</p> : null}
      {error ? <p id={errorId} className="form-field__error">{error}</p> : null}
    </div>
  );
}

const COPY = {
  create: { title: 'Nueva categoría', confirm: 'Crear categoría', busy: 'Creando…' },
  edit: { title: 'Editar categoría', confirm: 'Guardar cambios', busy: 'Guardando…' },
} as const;

/**
 * Discipline, name and age range of one category, as the federation sends them. Validation runs here for early feedback
 * only; the backend decides, and its field errors come back in `fieldErrors`.
 */
export function CategoryForm({ mode, initialValues, disciplines, others, status, saving, fieldErrors, submitError, onSubmit, onCancel }: CategoryFormProps) {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<FieldErrors>({});
  const shown = { ...errors, ...fieldErrors };
  const disciplineErrorId = `${useId()}-discipline-error`;
  const set = (field: keyof CategoryFormValues) => (value: string) => setValues((current) => ({ ...current, [field]: value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { errors: found, input } = validateCategoryForm(values, others, status);
    setErrors(found);
    if (input) onSubmit(input);
  };

  return (
    <ModalDialog
      title={COPY[mode].title}
      description="La disciplina, el nombre y el rango de edades, tal como los manda la federación. Por ejemplo: U13, de 12 a 13 años."
      busy={saving}
      onClose={onCancel}
    >
      <form className="form" noValidate onSubmit={submit}>
        {submitError ? <p className="form-alert" role="alert">{submitError}</p> : null}
        <fieldset className="member-form__section category-form__discipline" aria-describedby={shown.disciplineId ? disciplineErrorId : undefined}>
          <legend className="member-form__legend">Disciplina</legend>
          {disciplines.length === 0 ? (
            <p className="member-form__hint">No hay disciplinas activas. Creá una desde la sección Disciplinas.</p>
          ) : (
            <div className="check-group">
              {disciplines.map((discipline) => (
                <label key={discipline.id} className="check-group__option">
                  <input
                    type="radio"
                    name="disciplineId"
                    value={discipline.id}
                    checked={values.disciplineId === discipline.id}
                    aria-invalid={shown.disciplineId ? true : undefined}
                    aria-describedby={shown.disciplineId ? disciplineErrorId : undefined}
                    onChange={() => set('disciplineId')(discipline.id)}
                  />
                  <span>{disciplineOptionLabel(discipline)}</span>
                </label>
              ))}
            </div>
          )}
          {shown.disciplineId ? <p id={disciplineErrorId} className="form-field__error">{shown.disciplineId}</p> : null}
        </fieldset>
        <Field
          name="name"
          label="Nombre"
          placeholder="Por ejemplo: U13"
          maxLength={MAX_NAME_LENGTH}
          value={values.name}
          error={shown.name}
          onChange={set('name')}
        />
        <Field
          name="minAge"
          label="Edad mínima"
          inputMode="numeric"
          maxLength={3}
          placeholder="12"
          value={values.minAge}
          error={shown.minAge}
          onChange={set('minAge')}
        />
        <Field
          name="maxAge"
          label="Edad máxima"
          inputMode="numeric"
          maxLength={3}
          placeholder="13"
          hint="Dejala vacía si la categoría no tiene tope, como “desde 18 años”."
          value={values.maxAge}
          error={shown.maxAge}
          onChange={set('maxAge')}
        />
        <Field
          name="sortOrder"
          label="Orden"
          inputMode="numeric"
          maxLength={3}
          value={values.sortOrder}
          error={shown.sortOrder}
          hint="En qué lugar de la lista aparece. El más chico va primero."
          onChange={set('sortOrder')}
        />
        <div className="modal__actions">
          <button type="submit" className="button button--primary" disabled={saving}>
            {saving ? COPY[mode].busy : COPY[mode].confirm}
          </button>
          <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>
            Cancelar
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
