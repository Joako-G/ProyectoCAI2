import { useId, type ReactNode } from 'react';

/** What a control needs to be labelled by its field and to announce its error. */
export interface ControlProps {
  id: string;
  'aria-invalid'?: true;
  'aria-describedby'?: string;
}

interface FormFieldProps {
  label: string;
  error?: string;
  /** Receives the props that tie the control to the label and the error. */
  children: (control: ControlProps) => ReactNode;
}

/** A labelled control with its error message underneath. */
export function FormField({ label, error, children }: FormFieldProps) {
  const id = useId();
  return (
    <div className="form-field">
      <label htmlFor={id} className="form-field__label">{label}</label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? `${id}-error` : undefined })}
      {error ? <p id={`${id}-error`} className="form-field__error">{error}</p> : null}
    </div>
  );
}
