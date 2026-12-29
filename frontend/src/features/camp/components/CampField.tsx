import { useId, useState, type InputHTMLAttributes } from 'react';

interface CampFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  label: string;
  /** Tells apart the same field of several rows, for example `(persona 1)`. Only read aloud. */
  labelSuffix?: string;
  value: string;
  error?: string;
  /** A sign drawn inside the input, before or after what is typed. */
  before?: string;
  after?: string;
  /** Takes the whole row of the grid. */
  wide?: boolean;
  /** How the value reads while it is not being typed, for example with thousands separators. */
  format?: (value: string) => string;
  onChange: (value: string) => void;
}

/** A labelled text or date input of the camp forms, with its error under it. */
export function CampField({ label, labelSuffix, error, before, after, wide, format, value, onChange, onFocus, onBlur, ...input }: CampFieldProps) {
  const id = useId();
  const [typing, setTyping] = useState(false);
  return (
    <div className={wide ? 'form-field camp-field--wide' : 'form-field'}>
      <label htmlFor={id} className="form-field__label">
        {label}
        {labelSuffix ? <span className="visually-hidden"> {labelSuffix}</span> : null}
      </label>
      <span className="camp-field__box" data-before={before} data-after={after}>
        <input
          {...input}
          id={id}
          value={format && !typing ? format(value) : value}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onFocus={(event) => {
            setTyping(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setTyping(false);
            onBlur?.(event);
          }}
          onChange={(event) => onChange(event.target.value)}
        />
      </span>
      {error ? <p id={`${id}-error`} className="form-field__error">{error}</p> : null}
    </div>
  );
}
