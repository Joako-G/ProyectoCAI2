import { useId, useState } from 'react';
import { DNI_INPUT_MAX_LENGTH, dniChars } from '../../../utils/input-limits';
import type { Discipline } from '../../disciplines/types/discipline';
import { formatPesos } from '../../pricing/utils/pricing-format';
import type { PaymentMethod } from '../types/payment';
import type { TrialClassPrefill } from '../types/trial-class';
import { methodLabel, PAYMENT_METHODS } from '../utils/payment-format';
import type { TrialClassFailure } from '../utils/trial-class-format';

export interface TrialClassDraft {
  dni: string;
  firstName: string;
  lastName: string;
  disciplineId: string;
  method: PaymentMethod;
}

interface TrialClassFormProps {
  /** The disciplines that can take a trial class: active and priced. */
  disciplines: Discipline[];
  prefill?: TrialClassPrefill;
  /** Resolves to undefined when the server stored the charge, or to why it did not; never rejects. */
  onCharge: (draft: TrialClassDraft) => Promise<TrialClassFailure | undefined>;
}

const MAX_NAME_LENGTH = 80;

interface TextFieldProps {
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  numeric?: boolean;
}

function TextField({ label, value, error, onChange, numeric = false }: TextFieldProps) {
  const id = useId();
  return (
    <div className="form-field">
      <label htmlFor={id} className="form-field__label">{label}</label>
      <input
        id={id}
        type={numeric ? 'search' : 'text'}
        inputMode={numeric ? 'numeric' : undefined}
        autoComplete="off"
        maxLength={numeric ? DNI_INPUT_MAX_LENGTH : MAX_NAME_LENGTH}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(numeric ? dniChars(event.target.value) : event.target.value)}
      />
      {error ? <p id={`${id}-error`} className="form-field__error">{error}</p> : null}
    </div>
  );
}

/** Charge form of a trial class: the person, the discipline (with its price) and the method, then a confirmation with the total. */
export function TrialClassForm({ disciplines, prefill, onCharge }: TrialClassFormProps) {
  const [dni, setDni] = useState(prefill?.dni ?? '');
  const [firstName, setFirstName] = useState(prefill?.firstName ?? '');
  const [lastName, setLastName] = useState(prefill?.lastName ?? '');
  const [disciplineId, setDisciplineId] = useState('');
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<TrialClassFailure>();
  const disciplineFieldId = useId();

  const discipline = disciplines.find(({ id }) => id === disciplineId);
  const price = discipline?.trialClassPrice;
  const complete = dni !== '' && firstName.trim() !== '' && lastName.trim() !== '' && discipline !== undefined && price !== undefined && method !== '';

  // Any edit clears the last failure, so a stale message never sits next to changed data.
  function edit(update: () => void) {
    setFailure(undefined);
    update();
  }

  async function handleConfirm() {
    if (!complete || busy) return;
    setBusy(true);
    setFailure(undefined);
    const failed = await onCharge({ dni, firstName: firstName.trim(), lastName: lastName.trim(), disciplineId, method });
    setBusy(false);
    if (!failed) {
      setDni('');
      setFirstName('');
      setLastName('');
      setDisciplineId('');
      setMethod('');
      setConfirming(false);
      return;
    }
    setFailure(failed);
    // A rejected field goes back to editing; any other failure keeps the confirmation so the same charge can be retried.
    if (Object.keys(failed.fieldErrors).length > 0) setConfirming(false);
  }

  return (
    <>
      <fieldset className="payments-controls" disabled={confirming || busy}>
        <TextField label="DNI" value={dni} numeric error={failure?.fieldErrors.dni} onChange={(value) => edit(() => setDni(value))} />
        <TextField label="Nombre" value={firstName} error={failure?.fieldErrors.firstName} onChange={(value) => edit(() => setFirstName(value))} />
        <TextField label="Apellido" value={lastName} error={failure?.fieldErrors.lastName} onChange={(value) => edit(() => setLastName(value))} />
        <div className="form-field">
          <label htmlFor={disciplineFieldId} className="form-field__label">Disciplina</label>
          <select
            id={disciplineFieldId}
            value={disciplineId}
            aria-invalid={failure?.fieldErrors.disciplineId ? true : undefined}
            onChange={(event) => edit(() => setDisciplineId(event.target.value))}
          >
            <option value="">Elija una disciplina</option>
            {disciplines.map((option) => (
              <option key={option.id} value={option.id}>{option.name} · {formatPesos(option.trialClassPrice ?? 0)}</option>
            ))}
          </select>
          {failure?.fieldErrors.disciplineId ? <p className="form-field__error">{failure.fieldErrors.disciplineId}</p> : null}
        </div>
        <div className="segmented" role="radiogroup" aria-label="Medio de pago">
          {PAYMENT_METHODS.map((option) => (
            <label key={option.value} className="segmented__option">
              <input type="radio" name="trial-class-method" value={option.value} checked={method === option.value} onChange={() => edit(() => setMethod(option.value))} />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
        {failure?.fieldErrors.method ? <p className="form-field__error">{failure.fieldErrors.method}</p> : null}
      </fieldset>

      {confirming && discipline && price !== undefined && method !== '' ? (
        <p className="members-page__notice">
          Se cobrarán {formatPesos(price)} a {firstName.trim()} {lastName.trim()} (DNI {dni}) por una clase de prueba de {discipline.name}, en {methodLabel(method)}.
        </p>
      ) : null}
      {failure ? <p className="form-alert" role="alert">{failure.message}</p> : null}
      <div className="member-form__actions">
        {confirming ? (
          <>
            <button type="button" className="button button--primary" disabled={busy} onClick={handleConfirm}>{busy ? 'Cobrando…' : 'Confirmar cobro'}</button>
            <button type="button" className="button button--secondary" disabled={busy} onClick={() => setConfirming(false)}>Volver</button>
          </>
        ) : (
          <button type="button" className="button button--primary" disabled={!complete} onClick={() => { setFailure(undefined); setConfirming(true); }}>
            Cobrar clase de prueba
          </button>
        )}
      </div>
    </>
  );
}
