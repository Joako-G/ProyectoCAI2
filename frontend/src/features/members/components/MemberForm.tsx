import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import type { Category } from '../../categories/types/category';
import type { Discipline } from '../../disciplines/types/discipline';
import { disciplineOptionLabel } from '../../disciplines/utils/discipline-labels';
import { rangeLabel } from '../../categories/utils/category-labels';
import { DNI_INPUT_MAX_LENGTH, dniChars, phoneChars } from '../../../utils/input-limits';
import { validateConsentDraft, type ConsentDraft } from '../consent/consent-draft';
import type { MemberInput } from '../types/member';
import { addedDisciplineFeeNotice } from '../utils/member-fees';
import {
  CATEGORY_MISMATCH_MESSAGE,
  NO_CATEGORIES_MESSAGE,
  UNDER_MIN_AGE_MESSAGE,
  allowedCategoriesForAge,
  categoryOptionsFor,
  isBelowMinimumAge,
} from '../utils/member-category';
import {
  MAX_EMAIL_LENGTH,
  MAX_NAME_LENGTH,
  ageFromBirthDate,
  isMinorOn,
  validateMemberForm,
  type FieldErrors,
  type MemberFormValues,
} from '../utils/member-validation';
import { ConsentFields } from './ConsentFields';

interface MemberFormProps {
  mode: 'create' | 'edit';
  initialValues: MemberFormValues;
  /** Today's club date (`YYYY-MM-DD`): bounds the date fields and decides who is a minor. */
  today: string;
  /** Whole discipline catalog; inactive ones are offered only while the member already has them. */
  disciplines: Discipline[];
  /**
   * The club's categories, as Configuración holds them. Retired ones are offered only while the member
   * already has them, and an empty list means none have been loaded yet, which the form says out loud.
   */
  categories: Category[];
  saving: boolean;
  /** Errors reported by the backend, keyed like the form errors (`guardian.name`, ...). */
  fieldErrors?: FieldErrors;
  /** General error that does not belong to a single field. */
  submitError?: string;
  onSubmit: (input: MemberInput) => void;
  onCancel: () => void;
  /**
   * Step-by-step use (enrollment): which sections this form shows. Hidden sections are not validated and
   * keep their values in `initialValues`. Defaults to both.
   */
  sections?: readonly FormSection[];
  /** Step-by-step use: called with the raw values once the visible sections are valid, instead of `onSubmit`. */
  onContinue?: (values: MemberFormValues) => void;
  /** Step-by-step use: shows a Volver button; it hands back the current values, valid or not, so nothing typed is lost. */
  onBack?: (values: MemberFormValues) => void;
  /** Label of the main button; defaults to the create / edit wording. */
  submitLabel?: string;
  /** Registration only: asks for the consent to the processing of personal data after the data, and blocks the step without it. */
  consent?: { value: ConsentDraft; onChange: (value: ConsentDraft) => void };
}

export type FormSection = 'data' | 'disciplines';

/** Errors of the sections on screen only: a hidden section is neither shown nor allowed to block the step. */
function errorsForSections(errors: FieldErrors, sections: readonly FormSection[]): FieldErrors {
  return Object.fromEntries(
    Object.entries(errors).filter(([field]) => sections.includes(field === 'disciplineIds' ? 'disciplines' : 'data')),
  );
}

// Guardian inputs use the backend's dotted names so errors map 1:1; their state keys are flat.
const VALUE_KEY_BY_FIELD: Record<string, keyof MemberFormValues> = {
  'guardian.name': 'guardianName',
  'guardian.contact': 'guardianContact',
};

const MAX_PHONE_LENGTH = 20;
const SANITIZE_BY_FIELD: Record<string, (value: string) => string> = {
  dni: dniChars,
  whatsapp: (value) => phoneChars(value, MAX_PHONE_LENGTH),
  'guardian.contact': (value) => phoneChars(value, MAX_PHONE_LENGTH),
};

interface FieldProps {
  name: string;
  label: string;
  required?: boolean;
  error?: string;
  children: (props: {
    id: string;
    name: string;
    required: boolean;
    'aria-invalid': true | undefined;
    'aria-describedby': string | undefined;
  }) => ReactNode;
}

function Field({ name, label, required = true, error, children }: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="form-field">
      <label htmlFor={id} className="form-field__label">
        {label}
      </label>
      {children({
        id,
        name,
        required,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error ? errorId : undefined,
      })}
      {error ? (
        <p id={errorId} className="form-field__error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface DisciplineOption {
  id: string;
  label: string;
}

/** Active disciplines, plus the ones the member already had even if inactive or no longer in the catalog. */
function disciplineOptions(disciplines: Discipline[], assignedIds: string[]): DisciplineOption[] {
  const options = disciplines
    .filter((discipline) => discipline.status === 'active' || assignedIds.includes(discipline.id))
    .map((discipline) => ({ id: discipline.id, label: disciplineOptionLabel(discipline) }));
  const known = new Set(disciplines.map((discipline) => discipline.id));
  const unknown = assignedIds.filter((id) => !known.has(id)).map((id) => ({ id, label: `${id} (desconocida)` }));
  return [...options, ...unknown];
}

/** Presentational create/edit form. Validates on submit and reports the payload through `onSubmit`. */
export function MemberForm({
  mode,
  initialValues,
  today,
  disciplines,
  categories,
  saving,
  fieldErrors,
  submitError,
  onSubmit,
  onCancel,
  sections = ['data', 'disciplines'],
  onContinue,
  onBack,
  submitLabel,
  consent,
}: MemberFormProps) {
  const showData = sections.includes('data');
  const showDisciplines = sections.includes('disciplines');
  const [values, setValues] = useState<MemberFormValues>(initialValues);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [focusRequest, setFocusRequest] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (fieldErrors && Object.keys(fieldErrors).length > 0) {
      setErrors((current) => ({ ...current, ...fieldErrors }));
      setFocusRequest((current) => current + 1);
    }
  }, [fieldErrors]);

  useEffect(() => {
    if (focusRequest > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusRequest]);

  const isMinor = isMinorOn(values.birthDate, today);
  // Until the birth date is a real, non-future date every category is offered.
  const age = ageFromBirthDate(values.birthDate, today);
  // Until the birth date is a real, non-future date every offered category stands.
  const categoryOptions = categoryOptionsFor(categories, initialValues.category);
  const allowedCategories: readonly string[] =
    age === undefined ? categoryOptions.map(({ name }) => name) : allowedCategoriesForAge(age, categories);
  const birthDateError = errors.birthDate ?? (age !== undefined && isBelowMinimumAge(age) ? UNDER_MIN_AGE_MESSAGE : undefined);
  const [options] = useState(() => disciplineOptions(disciplines, initialValues.disciplineIds));
  const disciplinesErrorId = `${useId()}-disciplines-error`;
  // Only when editing: a new member's fees are shown by the enrollment's own collection step.
  const feeNotice = mode === 'edit' ? addedDisciplineFeeNotice(initialValues.disciplineIds, values.disciplineIds, disciplines) : null;

  function toggleDiscipline(id: string) {
    setValues((current) => ({
      ...current,
      disciplineIds: current.disciplineIds.includes(id)
        ? current.disciplineIds.filter((candidate) => candidate !== id)
        : [...current.disciplineIds, id],
    }));
    setErrors((current) => {
      const { disciplineIds: _cleared, ...rest } = current;
      return rest;
    });
  }

  function handleChange(event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) {
    const { name } = event.target;
    // Phone and DNI fields drop characters they can never hold, and every text field has a length cap.
    const value = SANITIZE_BY_FIELD[name]?.(event.target.value) ?? event.target.value;
    // A birth date that no longer fits the chosen category clears it, and says why.
    const nextAge = name === 'birthDate' ? ageFromBirthDate(value, today) : undefined;
    const dropCategory =
      nextAge !== undefined && values.category !== '' && !allowedCategoriesForAge(nextAge, categories).includes(values.category);
    setValues((current) => ({
      ...current,
      [VALUE_KEY_BY_FIELD[name] ?? name]: value,
      ...(dropCategory && { category: '' as const }),
    }));
    setErrors((current) => {
      const { [name]: _cleared, ...rest } = current;
      return dropCategory ? { ...rest, category: CATEGORY_MISMATCH_MESSAGE } : name in current ? rest : current;
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const result = validateMemberForm(values, today, categories);
    const visible = errorsForSections(result.errors, sections);
    const consentError = showData && consent ? validateConsentDraft(consent.value, today).error : undefined;
    if (consentError) visible.consent = consentError;
    setErrors(visible);
    if (Object.keys(visible).length > 0) setFocusRequest((current) => current + 1);
    else if (onContinue) onContinue(values);
    else if (result.input) onSubmit(result.input);
  }

  const text = (name: keyof MemberFormValues, fieldName: string = name) => ({
    value: values[name],
    onChange: handleChange,
    name: fieldName,
  });

  return (
    <form ref={formRef} className="member-form member-form--desk" noValidate onSubmit={handleSubmit}>
      {submitError ? (
        <p className="form-alert" role="alert">
          {submitError}
        </p>
      ) : null}

      {showData ? (
      <>
      <fieldset className="member-form__section">
        <legend className="member-form__legend">Datos personales</legend>
        <div className="member-form__grid">
          <Field name="firstName" label="Nombre" error={errors.firstName}>
            {(props) => <input type="text" autoComplete="off" maxLength={MAX_NAME_LENGTH} {...props} {...text('firstName')} />}
          </Field>
          <Field name="lastName" label="Apellido" error={errors.lastName}>
            {(props) => <input type="text" autoComplete="off" maxLength={MAX_NAME_LENGTH} {...props} {...text('lastName')} />}
          </Field>
          <Field name="dni" label="DNI" error={errors.dni}>
            {(props) => <input type="text" inputMode="numeric" autoComplete="off" maxLength={DNI_INPUT_MAX_LENGTH} {...props} {...text('dni')} />}
          </Field>
          <Field name="birthDate" label="Fecha de nacimiento (opcional)" required={false} error={birthDateError}>
            {(props) => <input type="date" max={today} {...props} {...text('birthDate')} />}
          </Field>
          <Field
            name="category"
            label="Categoría"
            error={errors.category ?? (categories.length === 0 ? NO_CATEGORIES_MESSAGE : undefined)}
          >
            {(props) => (
              <select {...props} value={values.category} onChange={handleChange} disabled={categories.length === 0}>
                <option value="">{categories.length === 0 ? 'Sin categorías cargadas' : 'Elegir categoría'}</option>
                {categoryOptions.map((category) => (
                  <option key={category.id} value={category.name} disabled={!allowedCategories.includes(category.name)}>
                    {category.name} ({rangeLabel(category)}){category.status === 'inactive' ? ' — inactiva' : ''}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field name="memberSince" label="Socio desde" error={errors.memberSince}>
            {(props) => <input type="date" max={today} {...props} {...text('memberSince')} />}
          </Field>
        </div>
      </fieldset>

      <fieldset className="member-form__section">
        <legend className="member-form__legend">Contacto</legend>
        <div className="member-form__grid">
          <Field name="whatsapp" label="WhatsApp" error={errors.whatsapp}>
            {(props) => <input type="tel" autoComplete="off" maxLength={MAX_PHONE_LENGTH} {...props} {...text('whatsapp')} />}
          </Field>
          <Field name="email" label="Email (opcional)" required={false} error={errors.email}>
            {(props) => <input type="email" autoComplete="off" maxLength={MAX_EMAIL_LENGTH} {...props} {...text('email')} />}
          </Field>
        </div>
      </fieldset>
      </>
      ) : null}

      {showData && consent ? (
        <ConsentFields
          value={consent.value}
          today={today}
          error={errors.consent}
          onChange={(next) => {
            consent.onChange(next);
            setErrors((current) => {
              const { consent: _cleared, ...rest } = current;
              return rest;
            });
          }}
        />
      ) : null}

      {showDisciplines ? (
      <fieldset className="member-form__section" aria-describedby={errors.disciplineIds ? disciplinesErrorId : undefined}>
        <legend className="member-form__legend">Disciplinas</legend>
        {options.length === 0 ? (
          <p className="member-form__hint">No hay disciplinas activas. Creá una desde la sección Disciplinas.</p>
        ) : (
          <div className="check-group">
            {options.map((option) => (
              <label key={option.id} className="check-group__option">
                <input
                  type="checkbox"
                  name="disciplineIds"
                  value={option.id}
                  checked={values.disciplineIds.includes(option.id)}
                  aria-invalid={errors.disciplineIds ? true : undefined}
                  aria-describedby={errors.disciplineIds ? disciplinesErrorId : undefined}
                  onChange={() => toggleDiscipline(option.id)}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        )}
        {errors.disciplineIds ? (
          <p id={disciplinesErrorId} className="form-field__error">
            {errors.disciplineIds}
          </p>
        ) : null}
        {feeNotice ? (
          <p className="member-form__hint member-form__hint--fee" role="status">
            {feeNotice}
          </p>
        ) : null}
      </fieldset>
      ) : null}

      {showData && isMinor ? (
        <fieldset className="member-form__section">
          <legend className="member-form__legend">Tutor o responsable</legend>
          <p className="member-form__hint">El socio es menor de 18 años: el tutor es obligatorio.</p>
          <div className="member-form__grid">
            <Field name="guardian.name" label="Nombre del tutor" error={errors['guardian.name']}>
              {(props) => <input type="text" autoComplete="off" maxLength={MAX_NAME_LENGTH} {...props} {...text('guardianName', 'guardian.name')} />}
            </Field>
            <Field name="guardian.contact" label="Contacto del tutor" error={errors['guardian.contact']}>
              {(props) => <input type="tel" autoComplete="off" maxLength={MAX_PHONE_LENGTH} {...props} {...text('guardianContact', 'guardian.contact')} />}
            </Field>
          </div>
        </fieldset>
      ) : null}

      <div className="member-form__actions">
        <button type="button" className="button button--secondary member-form__cancel" disabled={saving} onClick={onCancel}>
          Cancelar
        </button>
        {onBack ? (
          <button type="button" className="button button--secondary" disabled={saving} onClick={() => onBack(values)}>
            Volver
          </button>
        ) : null}
        <button type="submit" className="button button--primary" disabled={saving}>
          {saving ? 'Guardando…' : (submitLabel ?? (mode === 'create' ? 'Crear socio' : 'Guardar cambios'))}
        </button>
      </div>
    </form>
  );
}
