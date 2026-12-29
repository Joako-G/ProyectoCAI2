import { useEffect, useId, useState, type FocusEvent, type FormEvent } from 'react';
import { DNI_INPUT_MAX_LENGTH, dniChars, phoneChars } from '../../../utils/input-limits';
import { formatIsoDate } from '../../members/utils/member-format';
import { MAX_EMAIL_LENGTH, MAX_NAME_LENGTH } from '../../members/utils/member-validation';
import { useFocusFirstError } from '../hooks/useFocusFirstError';
import type { CampSeason } from '../types/camp';
import type { CampEnrollmentInput, NewCampEnrollmentInput, PickupPerson } from '../types/enrollment';
import { MODALITY_LABEL, TURNO_LABEL } from '../utils/camp-labels';
import { campPeriod } from '../utils/camp-rules';
import {
  MAX_ADDRESS_LENGTH,
  MAX_PICKUP_PERSONS,
  WEEKEND_MESSAGE,
  latestBirthDate,
  validateEnrollmentForm,
  type EnrollmentFormErrors,
  type EnrollmentFormValues,
} from '../utils/enrollment-validation';
import { CampField } from './CampField';
import { PickupPersonsFields } from './PickupPersonsFields';

interface EnrollmentFormProps {
  initialValues: EnrollmentFormValues;
  isNew: boolean;
  storedStartsOn?: string;
  /** Kept while the modality and the start date stay as they were saved. */
  storedEndsOn?: string;
  storedBirthDate?: string;
  periodLocked: boolean;
  season?: CampSeason;
  today: string;
  saving: boolean;
  serverErrors?: EnrollmentFormErrors;
  serverMessage?: string;
  submitLabel: string;
  onSubmit: (input: CampEnrollmentInput | NewCampEnrollmentInput) => void;
  onCancel: () => void;
}

type TextName = Exclude<keyof EnrollmentFormValues, 'turno' | 'modality' | 'pickupPersons'>;

interface SelectFieldProps {
  label: string;
  value: string;
  options: Record<string, string>;
  error?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  onBlur: (event: FocusEvent) => void;
}

function SelectField({ label, value, options, error, disabled, onChange, onBlur }: SelectFieldProps) {
  const id = useId();
  return (
    <div className="form-field">
      <label htmlFor={id} className="form-field__label">{label}</label>
      <select id={id} required value={value} onBlur={onBlur} disabled={disabled} aria-invalid={error ? true : undefined} onChange={(event) => onChange(event.target.value)}>
        <option value="">Elija una opción</option>
        {Object.entries(options).map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
      {error ? <p className="form-field__error">{error}</p> : null}
    </div>
  );
}

/** The backend names the consent fields by their path; every other error has the name of its field. */
function errorKeyOf(name: keyof EnrollmentFormValues): string {
  if (name === 'guardianName') return 'consent.guardianName';
  return name === 'consentGivenOn' ? 'consent.givenOn' : name;
}

/** The paper form "Colonia de Vacaciones". Validates each field when it is left and all of them on submit, and reports the body through `onSubmit`. */
export function EnrollmentForm(props: EnrollmentFormProps) {
  const { initialValues, isNew, storedStartsOn, storedEndsOn, storedBirthDate, periodLocked, season, today, saving, serverErrors, serverMessage, submitLabel, onSubmit, onCancel } = props;
  const [values, setValues] = useState(initialValues);
  // Error keys on show: the fields the user already left, plus the wrong ones of a refused save.
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [refused, setRefused] = useState<EnrollmentFormErrors>({});
  const { formRef, focusFirstError } = useFocusFirstError();
  const endDateId = useId();
  const validation = validateEnrollmentForm(values, { today, season, isNew, storedStartsOn, storedBirthDate });
  // A weekend is a complete date, so its error does not wait for the field to be left.
  const isShown = ([key, message]: [string, string]) => checked.has(key) || message === WEEKEND_MESSAGE;
  const errors: EnrollmentFormErrors = { ...refused, ...Object.fromEntries(Object.entries(validation.errors).filter(isShown)) };
  const periodKept = storedEndsOn !== undefined && values.startsOn === initialValues.startsOn && values.modality === initialValues.modality;
  const period = values.modality && !periodKept ? campPeriod(values.startsOn, values.modality, season?.endDate) : undefined;
  const endsOn = periodKept ? storedEndsOn : period?.endsOn;
  const wholeMonth = values.modality === 'month';

  useEffect(() => {
    if (!serverErrors) return;
    setRefused(serverErrors);
    if (Object.keys(serverErrors).length > 0) focusFirstError();
  }, [serverErrors, focusFirstError]);

  const check = (keys: readonly string[]) => setChecked((current) => new Set([...current, ...keys]));

  function change(name: keyof EnrollmentFormValues, value: string | PickupPerson[]) {
    setValues((current) => ({ ...current, [name]: value }));
    // What the server refused no longer describes a field that changed.
    setRefused(({ [errorKeyOf(name)]: _changed, ...rest }) => rest);
  }

  function leave(key: string, event: FocusEvent) {
    // An error that appears between pressing and releasing a button would move it away and lose the click.
    if (event.relatedTarget instanceof HTMLButtonElement) return;
    // The two parents' phones are one requirement, checked after the second one.
    check(key === 'motherPhone' ? [key, 'phones'] : [key]);
  }

  const field = (name: TextName, label: string, input: { type?: string; maxLength?: number; clean?: (value: string) => string; max?: string; min?: string; disabled?: boolean; required?: boolean } = {}) => {
    const { clean = (value: string) => value, ...attributes } = input;
    const errorKey = errorKeyOf(name);
    // "One of the parents' phones" is shown on the first of the two fields.
    const error = errors[errorKey] ?? (name === 'fatherPhone' ? errors.phones : undefined);
    return <CampField label={label} value={values[name]} error={error} required {...attributes} onBlur={(event) => leave(errorKey, event)} onChange={(value) => change(name, clean(value))} />;
  };

  const phone = { type: 'tel', clean: phoneChars, required: false };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setRefused({});
    if (validation.input) {
      onSubmit(validation.input);
      return;
    }
    check(Object.keys(validation.errors));
    focusFirstError();
  }

  return (
    <form ref={formRef} className="member-form member-form--desk" noValidate onSubmit={handleSubmit}>
      <p className="member-form__hint">Todos los datos son obligatorios, salvo los que dicen (opcional). Complete el teléfono del papá o el de la mamá: alcanza con uno.</p>
      <fieldset className="member-form__section" disabled={saving}>
        <legend className="member-form__legend">Datos personales</legend>
        <div className="member-form__grid">
          {field('firstName', 'Nombre', { maxLength: MAX_NAME_LENGTH })}
          {field('lastName', 'Apellido', { maxLength: MAX_NAME_LENGTH })}
          {field('dni', 'DNI', { maxLength: DNI_INPUT_MAX_LENGTH, clean: dniChars })}
          {field('birthDate', 'Fecha de nacimiento', { type: 'date', max: latestBirthDate(today) })}
          {field('address', 'Domicilio', { maxLength: MAX_ADDRESS_LENGTH })}
          {field('ownPhone', 'Teléfono propio (opcional)', phone)}
          {field('fatherPhone', 'Teléfono del papá', phone)}
          {field('motherPhone', 'Teléfono de la mamá', phone)}
          {field('email', 'Mail (opcional)', { type: 'email', required: false, maxLength: MAX_EMAIL_LENGTH })}
        </div>
      </fieldset>

      <fieldset className="member-form__section" disabled={saving}>
        <legend className="member-form__legend">Colonia</legend>
        <div className="member-form__grid">
          <SelectField label="Turno" value={values.turno} options={TURNO_LABEL} error={errors.turno} onChange={(value) => change('turno', value)} onBlur={(event) => leave('turno', event)} />
          <SelectField label="Modalidad" value={values.modality} options={MODALITY_LABEL} error={errors.modality} disabled={periodLocked} onChange={(value) => change('modality', value)} onBlur={(event) => leave('modality', event)} />
          {field('startsOn', 'Fecha de inicio', { type: 'date', min: season?.startDate, max: season?.endDate, disabled: periodLocked })}
          <div className="form-field">
            <label htmlFor={endDateId} className="form-field__label">Fecha de fin</label>
            <output id={endDateId}>{endsOn ? formatIsoDate(endsOn) : '—'}</output>
          </div>
        </div>
        {period && period.days < period.fullDays && !validation.errors.startsOn ? (
          <p className="member-form__hint" role="status">
            {wholeMonth ? 'El mes completo' : 'La colonia'}
            {` termina el ${formatIsoDate(period.endsOn)}: ${period.days === 1 ? 'es 1 día' : `son ${period.days} días`}`}
            {wholeMonth ? '' : ` en lugar de ${period.fullDays}`}, al precio completo de la modalidad.
          </p>
        ) : null}
        {periodLocked ? <p className="member-form__hint">Ya está cobrada: para cambiar modalidad o fechas anulá el cobro.</p> : null}
      </fieldset>

      <PickupPersonsFields
        persons={values.pickupPersons}
        errors={errors}
        max={MAX_PICKUP_PERSONS}
        disabled={saving}
        onChange={(persons) => {
          // The errors are keyed by row, so they are dropped when a row is removed.
          const isRowKey = (key: string) => key.startsWith('pickupPersons');
          setRefused((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !isRowKey(key))));
          if (persons.length < values.pickupPersons.length) setChecked((current) => new Set([...current].filter((key) => !isRowKey(key))));
          change('pickupPersons', persons);
        }}
        onLeave={leave}
      />

      {isNew ? (
        <fieldset className="member-form__section" disabled={saving}>
          <legend className="member-form__legend">Consentimiento</legend>
          <div className="member-form__grid">
            {field('guardianName', 'Nombre del padre, madre o tutor que firmó', { maxLength: MAX_NAME_LENGTH * 2 })}
            {field('consentGivenOn', 'Fecha de la firma', { type: 'date', max: today })}
          </div>
        </fieldset>
      ) : null}

      {serverMessage ? <p className="form-alert" role="alert">{serverMessage}</p> : null}
      <div className="member-form__actions">
        <button type="submit" className="button button--primary" disabled={saving}>{saving ? 'Guardando…' : submitLabel}</button>
        <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}
