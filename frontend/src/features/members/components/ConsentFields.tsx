import { useId } from 'react';
import { CONSENT_ACCEPTANCE_LABEL, CONSENT_PARAGRAPHS, CONSENT_TITLE } from '../consent/consent-text';
import type { ConsentDraft } from '../consent/consent-draft';

interface ConsentFieldsProps {
  value: ConsentDraft;
  /** Today's club date (`YYYY-MM-DD`): the latest date a signed paper can carry. */
  today: string;
  /** Spanish message of what is wrong with the consent; shown under the options. */
  error?: string;
  disabled?: boolean;
  onChange: (value: ConsentDraft) => void;
}

/**
 * Presentational: the two ways the member gives the consent to the processing of personal data (RNF-09). Virtual shows
 * the text to read and a required acceptance; paper asks for the date of the form the member signed.
 */
export function ConsentFields({ value, today, error, disabled = false, onChange }: ConsentFieldsProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const describedBy = error ? errorId : undefined;

  return (
    <fieldset className="member-form__section consent-fields" aria-describedby={describedBy} disabled={disabled}>
      <legend className="member-form__legend">Consentimiento de datos personales</legend>

      <div className="check-group" role="radiogroup" aria-label="Forma del consentimiento">
        <label className="check-group__option">
          <input
            type="radio"
            name={`${id}-form`}
            checked={value.form === 'virtual'}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            onChange={() => onChange({ ...value, form: 'virtual' })}
          />
          <span>Consentimiento virtual</span>
        </label>
        <label className="check-group__option">
          <input
            type="radio"
            name={`${id}-form`}
            checked={value.form === 'paper'}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            onChange={() => onChange({ ...value, form: 'paper' })}
          />
          <span>Consentimiento en papel</span>
        </label>
      </div>

      {value.form === 'virtual' ? (
        <>
          <div className="consent-fields__text" tabIndex={0} role="region" aria-label={CONSENT_TITLE}>
            <h4 className="consent-fields__title">{CONSENT_TITLE}</h4>
            {CONSENT_PARAGRAPHS.map((paragraph) => (
              <p key={paragraph.text.slice(0, 40)}>
                {paragraph.lead ? <strong>{paragraph.lead} </strong> : null}
                {paragraph.text}
              </p>
            ))}
          </div>
          <label className="check-group__option consent-fields__accept">
            <input
              type="checkbox"
              checked={value.accepted}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy}
              onChange={(event) => onChange({ ...value, accepted: event.target.checked })}
            />
            <span>{CONSENT_ACCEPTANCE_LABEL}</span>
          </label>
        </>
      ) : null}

      {value.form === 'paper' ? (
        <div className="form-field">
          <label htmlFor={`${id}-given-on`} className="form-field__label">
            Fecha de firma
          </label>
          <input
            id={`${id}-given-on`}
            type="date"
            max={today}
            required
            value={value.givenOn}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            onChange={(event) => onChange({ ...value, givenOn: event.target.value })}
          />
        </div>
      ) : null}

      {error ? (
        <p id={errorId} className="form-field__error" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
