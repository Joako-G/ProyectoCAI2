import { useEffect, useId, useState, type FocusEvent, type FormEvent } from 'react';
import { DNI_INPUT_MAX_LENGTH, dniChars, phoneChars } from '../../../utils/input-limits';
import { formatIsoDate } from '../../members/utils/member-format';
import { MAX_EMAIL_LENGTH, MAX_NAME_LENGTH } from '../../members/utils/member-validation';
import { useFocusFirstError } from '../hooks/useFocusFirstError';
import type { CampSeasonState } from '../hooks/useCampSeason';
import type { CampEnrollment, CampEnrollmentInput, NewCampEnrollmentInput, PickupPerson } from '../types/enrollment';
import { rateDuration, ratePrice, TURNO_HOURS, TURNO_LABEL } from '../utils/camp-labels';
import { campPeriod } from '../utils/camp-rules';
import {
  MAX_ADDRESS_LENGTH,
  MAX_PICKUP_PERSONS,
  WEEKEND_MESSAGE,
  keepsPeriod,
  latestBirthDate,
  validateEnrollmentForm,
  type EnrollmentFormErrors,
  type EnrollmentFormValues,
} from '../utils/enrollment-validation';
import { CampChoice } from './CampChoice';
import { CampField } from './CampField';
import { CampSection } from './CampSection';
import { EnrollmentSummary } from './EnrollmentSummary';
import { PickupPersonsFields } from './PickupPersonsFields';
import { ReadNotice } from './ReadNotice';

interface EnrollmentFormProps {
  initialValues: EnrollmentFormValues;
  /** The enrollment being edited; absent for a new one. */
  stored?: CampEnrollment;
  periodLocked: boolean;
  season: CampSeasonState;
  onRetrySeason: () => void;
  today: string;
  saving: boolean;
  serverErrors?: EnrollmentFormErrors;
  serverMessage?: string;
  submitLabel: string;
  onSubmit: (input: CampEnrollmentInput | NewCampEnrollmentInput) => void;
  onCancel: () => void;
}

type TextName = Exclude<keyof EnrollmentFormValues, 'turno' | 'modality' | 'pickupPersons'>;

/** The backend names the consent fields by their path; every other error has the name of its field. */
function errorKeyOf(name: keyof EnrollmentFormValues): string {
  if (name === 'guardianName') return 'consent.guardianName';
  return name === 'consentGivenOn' ? 'consent.givenOn' : name;
}

/** The paper form "Colonia de Vacaciones". Validates each field when it is left and all of them on submit, and reports the body through `onSubmit`. */
export function EnrollmentForm(props: EnrollmentFormProps) {
  const { initialValues, stored, periodLocked, season: seasonState, onRetrySeason, today, saving, serverErrors, serverMessage, submitLabel, onSubmit, onCancel } = props;
  const isNew = !stored;
  const season = seasonState.phase === 'ready' ? seasonState.season : undefined;
  const [values, setValues] = useState(initialValues);
  // Error keys on show: the fields the user already left, plus the wrong ones of a refused save.
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [refused, setRefused] = useState<EnrollmentFormErrors>({});
  const { formRef, focusFirstError } = useFocusFirstError();
  const endDateId = useId();
  const validation = validateEnrollmentForm(values, { today, season, isNew, stored });
  // A weekend is a complete date, so its error does not wait for the field to be left.
  const isShown = ([key, message]: [string, string]) => checked.has(key) || message === WEEKEND_MESSAGE;
  const errors: EnrollmentFormErrors = { ...refused, ...Object.fromEntries(Object.entries(validation.errors).filter(isShown)) };
  const rate = season?.rates.find(({ id }) => id === values.modality);
  const daily = rate?.unit === 'daily';
  const kept = keepsPeriod(values, stored, season);
  const period = rate && !kept ? campPeriod(values.startsOn, rate, season?.endDate) : undefined;
  const endsOn = daily ? values.endsOn : kept ? stored!.endsOn : (period?.endsOn ?? '');
  const wholeMonth = rate?.unit === 'month';
  const modalities = (season?.rates ?? []).map((option) => ({ value: option.id, title: option.name, detail: rateDuration(option), amount: ratePrice(option) }));
  // A price removed from the season stays on the enrollments that already had it.
  const removed = stored && season && !season.rates.some(({ id }) => id === stored.modality);
  if (removed) modalities.push({ value: stored.modality, title: stored.modalityName, detail: 'Ya no se ofrece', amount: '' });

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

  const field = (name: TextName, label: string, input: { type?: string; maxLength?: number; clean?: (value: string) => string; max?: string; min?: string; disabled?: boolean; required?: boolean; wide?: boolean; inputMode?: 'numeric' } = {}) => {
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
    <form ref={formRef} className="member-form member-form--desk camp-form camp-enroll" noValidate onSubmit={handleSubmit}>
      <div className="camp-enroll__fields">
        <CampSection title="Datos del chico" hint="Todos los datos son obligatorios, salvo los que dicen (opcional)." disabled={saving}>
          <div className="camp-grid">
            {field('firstName', 'Nombre', { maxLength: MAX_NAME_LENGTH })}
            {field('lastName', 'Apellido', { maxLength: MAX_NAME_LENGTH })}
            {field('dni', 'DNI', { maxLength: DNI_INPUT_MAX_LENGTH, clean: dniChars, inputMode: 'numeric' })}
            {field('birthDate', 'Fecha de nacimiento', { type: 'date', max: latestBirthDate(today) })}
            {field('address', 'Domicilio', { maxLength: MAX_ADDRESS_LENGTH, wide: true })}
          </div>
        </CampSection>

        <CampSection title="Contacto" hint="Complete el teléfono del papá o el de la mamá: alcanza con uno. Ahí se envía el comprobante por WhatsApp." disabled={saving}>
          <div className="camp-grid">
            {field('fatherPhone', 'Teléfono del papá', phone)}
            {field('motherPhone', 'Teléfono de la mamá', phone)}
            {field('ownPhone', 'Teléfono propio (opcional)', phone)}
            {field('email', 'Mail (opcional)', { type: 'email', required: false, maxLength: MAX_EMAIL_LENGTH })}
          </div>
        </CampSection>

        <CampSection title="Estadía" hint="La colonia es de lunes a viernes." disabled={saving}>
          <CampChoice
            label="Turno"
            options={(['morning', 'afternoon'] as const).map((value) => ({ value, title: TURNO_LABEL[value], detail: TURNO_HOURS[value] }))}
            value={values.turno}
            error={errors.turno}
            required
            onChange={(value) => change('turno', value)}
            onBlur={(event) => leave('turno', event)}
          />
          {seasonState.phase !== 'ready' ? (
            <ReadNotice state={seasonState} loading="Cargando precios…" failed="No se pudieron cargar los precios." onRetry={onRetrySeason} />
          ) : (
            <CampChoice
              label="Modalidad"
              options={modalities.map((option) => ({ ...option, disabled: periodLocked }))}
              value={values.modality}
              error={errors.modality}
              required
              onChange={(value) => change('modality', value)}
              onBlur={(event) => leave('modality', event)}
            />
          )}
          <div className="camp-grid">
            {field('startsOn', 'Fecha de inicio', { type: 'date', min: season?.startDate, max: season?.endDate, disabled: periodLocked })}
            {daily ? (
              field('endsOn', 'Fecha de fin', { type: 'date', min: values.startsOn || season?.startDate, max: season?.endDate, disabled: periodLocked })
            ) : (
              <div className="form-field">
                <label htmlFor={endDateId} className="form-field__label">Fecha de fin</label>
                <output id={endDateId} className="camp-output">{endsOn ? formatIsoDate(endsOn) : 'Se calcula sola'}</output>
              </div>
            )}
          </div>
          {period && period.days < period.fullDays && !validation.errors.startsOn ? (
            <p className="camp-note" role="status">
              {wholeMonth ? 'El mes completo' : 'La colonia'}
              {` termina el ${formatIsoDate(period.endsOn)}: ${period.days === 1 ? 'es 1 día' : `son ${period.days} días`}`}
              {wholeMonth ? '' : ` en lugar de ${period.fullDays}`}, al precio completo de la modalidad.
            </p>
          ) : null}
          {periodLocked ? <p className="camp-note">Ya está cobrada: para cambiar modalidad o fechas, anule el cobro.</p> : null}
        </CampSection>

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
          <CampSection title="Consentimiento" hint="Como figura en el papel firmado." disabled={saving}>
            <div className="camp-grid">
              {field('guardianName', 'Nombre del padre, madre o tutor que firmó', { maxLength: MAX_NAME_LENGTH * 2 })}
              {field('consentGivenOn', 'Fecha de la firma', { type: 'date', max: today })}
            </div>
          </CampSection>
        ) : null}
      </div>

      <EnrollmentSummary
        childName={`${values.firstName} ${values.lastName}`.trim()}
        turno={values.turno}
        modalityName={rate?.name ?? (removed && kept ? stored.modalityName : undefined)}
        rate={rate}
        startsOn={values.startsOn}
        endsOn={endsOn}
      />

      <div className="camp-enroll__end">
        {serverMessage ? <p className="form-alert" role="alert">{serverMessage}</p> : null}
        <div className="member-form__actions">
          <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>Cancelar</button>
          <button type="submit" className="button button--primary" disabled={saving}>{saving ? 'Guardando…' : submitLabel}</button>
        </div>
      </div>
    </form>
  );
}
