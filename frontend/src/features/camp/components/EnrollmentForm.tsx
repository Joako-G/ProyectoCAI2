import { useId, useState, type FormEvent } from 'react';
import { DNI_INPUT_MAX_LENGTH, dniChars, phoneChars } from '../../../utils/input-limits';
import { formatIsoDate } from '../../members/utils/member-format';
import { MAX_EMAIL_LENGTH, MAX_NAME_LENGTH } from '../../members/utils/member-validation';
import type { CampSeason } from '../types/camp';
import type { CampEnrollmentInput, NewCampEnrollmentInput, PickupPerson } from '../types/enrollment';
import { MODALITY_LABEL, TURNO_LABEL } from '../utils/camp-labels';
import { campEndDate } from '../utils/camp-rules';
import {
  MAX_ADDRESS_LENGTH,
  MAX_PICKUP_PERSONS,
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
  periodLocked: boolean;
  season?: CampSeason;
  today: string;
  saving: boolean;
  serverErrors?: EnrollmentFormErrors;
  serverMessage?: string;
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
}

function SelectField({ label, value, options, error, disabled, onChange }: SelectFieldProps) {
  const id = useId();
  return (
    <div className="form-field">
      <label htmlFor={id} className="form-field__label">{label}</label>
      <select id={id} value={value} disabled={disabled} aria-invalid={error ? true : undefined} onChange={(event) => onChange(event.target.value)}>
        <option value="">Elija una opción</option>
        {Object.entries(options).map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
      {error ? <p className="form-field__error">{error}</p> : null}
    </div>
  );
}

/** The paper form "Colonia de Vacaciones". Validates on submit and reports the body through `onSubmit`. */
export function EnrollmentForm(props: EnrollmentFormProps) {
  const { initialValues, isNew, storedStartsOn, periodLocked, season, today, saving, serverErrors, serverMessage, onSubmit, onCancel } = props;
  const [values, setValues] = useState(initialValues);
  const [clientErrors, setClientErrors] = useState<EnrollmentFormErrors>({});
  const endDateId = useId();
  const errors = { ...serverErrors, ...clientErrors };
  const endsOn = values.modality ? campEndDate(values.startsOn, values.modality) : '';

  const change = (name: keyof EnrollmentFormValues, value: string | PickupPerson[]) => setValues((current) => ({ ...current, [name]: value }));

  const field = (name: TextName, label: string, input: { type?: string; maxLength?: number; clean?: (value: string) => string; max?: string; min?: string; disabled?: boolean } = {}) => {
    const { clean = (value: string) => value, ...attributes } = input;
    const errorKey = name === 'guardianName' ? 'consent.guardianName' : name === 'consentGivenOn' ? 'consent.givenOn' : name;
    return <CampField label={label} value={values[name]} error={errors[errorKey]} {...attributes} onChange={(value) => change(name, clean(value))} />;
  };

  const phone = { type: 'tel', clean: phoneChars };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const result = validateEnrollmentForm(values, { today, season, isNew, storedStartsOn });
    setClientErrors(result.errors);
    if (result.input) onSubmit(result.input);
  }

  return (
    <form className="member-form" noValidate onSubmit={handleSubmit}>
      <fieldset className="member-form__section" disabled={saving}>
        <legend className="member-form__legend">Datos personales</legend>
        <div className="member-form__grid">
          {field('firstName', 'Nombre', { maxLength: MAX_NAME_LENGTH })}
          {field('lastName', 'Apellido', { maxLength: MAX_NAME_LENGTH })}
          {field('dni', 'DNI', { maxLength: DNI_INPUT_MAX_LENGTH, clean: dniChars })}
          {field('birthDate', 'Fecha de nacimiento', { type: 'date', max: today })}
          {field('address', 'Domicilio', { maxLength: MAX_ADDRESS_LENGTH })}
          {field('ownPhone', 'Teléfono propio', phone)}
          {field('fatherPhone', 'Teléfono del papá', phone)}
          {field('motherPhone', 'Teléfono de la mamá', phone)}
          {field('email', 'Mail', { type: 'email', maxLength: MAX_EMAIL_LENGTH })}
        </div>
        {errors.phones ? <p className="form-field__error">{errors.phones}</p> : null}
      </fieldset>

      <fieldset className="member-form__section" disabled={saving}>
        <legend className="member-form__legend">Colonia</legend>
        <div className="member-form__grid">
          <SelectField label="Turno" value={values.turno} options={TURNO_LABEL} error={errors.turno} onChange={(value) => change('turno', value)} />
          <SelectField label="Modalidad" value={values.modality} options={MODALITY_LABEL} error={errors.modality} disabled={periodLocked} onChange={(value) => change('modality', value)} />
          {field('startsOn', 'Fecha de inicio', { type: 'date', min: season?.startDate, max: season?.endDate, disabled: periodLocked })}
          <div className="form-field">
            <label htmlFor={endDateId} className="form-field__label">Fecha de fin</label>
            <output id={endDateId}>{endsOn ? formatIsoDate(endsOn) : '—'}</output>
          </div>
        </div>
        {periodLocked ? <p className="member-form__hint">Ya está cobrada: para cambiar modalidad o fechas anulá el cobro.</p> : null}
      </fieldset>

      <PickupPersonsFields
        persons={values.pickupPersons}
        errors={errors}
        max={MAX_PICKUP_PERSONS}
        disabled={saving}
        onChange={(persons) => {
          // The errors are keyed by row, so they are dropped when the rows change.
          setClientErrors({});
          change('pickupPersons', persons);
        }}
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
        <button type="submit" className="button button--primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar inscripción'}</button>
        <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}
