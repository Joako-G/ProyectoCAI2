import { useId, type InputHTMLAttributes } from 'react';

interface CampFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}

/** A labelled text or date input of the camp forms, with its error under it. */
export function CampField({ label, error, onChange, ...input }: CampFieldProps) {
  const id = useId();
  return (
    <div className="form-field">
      <label htmlFor={id} className="form-field__label">{label}</label>
      <input
        {...input}
        id={id}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? <p id={`${id}-error`} className="form-field__error">{error}</p> : null}
    </div>
  );
}
