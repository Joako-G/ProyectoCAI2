import { useId } from 'react';

interface CampSelectProps<T extends string> {
  label: string;
  /** Tells apart the same field of several rows. Only read aloud. */
  labelSuffix?: string;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
}

/** A labelled select of the camp forms, for a value that is always set. */
export function CampSelect<T extends string>({ label, labelSuffix, value, options, onChange }: CampSelectProps<T>) {
  const id = useId();
  return (
    <div className="form-field">
      <label htmlFor={id} className="form-field__label">
        {label}
        {labelSuffix ? <span className="visually-hidden"> {labelSuffix}</span> : null}
      </label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value as T)}>
        {(Object.entries(options) as Array<[T, string]>).map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
    </div>
  );
}
