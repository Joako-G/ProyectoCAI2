import { useId, type FocusEvent } from 'react';

export interface CampChoiceOption {
  value: string;
  title: string;
  /** What it means, under the title. */
  detail?: string;
  /** Its price or saving. */
  amount?: string;
  disabled?: boolean;
}

interface CampChoiceProps {
  label: string;
  /** The label is always read aloud; it is drawn unless the section already says it. */
  labelHidden?: boolean;
  options: readonly CampChoiceOption[];
  value: string;
  error?: string;
  required?: boolean;
  onChange: (value: string) => void;
  onBlur?: (event: FocusEvent) => void;
}

/** One choice among a few, each drawn as a card with what it means and what it costs. */
export function CampChoice({ label, labelHidden, options, value, error, required, onChange, onBlur }: CampChoiceProps) {
  const id = useId();
  return (
    <div className="form-field">
      <span id={`${id}-label`} className={labelHidden ? 'visually-hidden' : 'form-field__label'}>{label}</span>
      <div className="camp-choice" role="radiogroup" aria-labelledby={`${id}-label`}>
        {options.map((option, index) => {
          const key = `${id}-${index}`;
          const described = [option.detail && `${key}-detail`, option.amount && `${key}-amount`, error && `${id}-error`].filter(Boolean).join(' ');
          return (
            <label key={option.value} className="camp-choice__card">
              <input
                type="radio"
                name={id}
                checked={value === option.value}
                disabled={option.disabled}
                required={required}
                aria-invalid={error ? true : undefined}
                aria-labelledby={`${key}-title`}
                aria-describedby={described || undefined}
                onChange={() => onChange(option.value)}
                onBlur={onBlur}
              />
              <span className="camp-choice__text">
                <span id={`${key}-title`} className="camp-choice__title">{option.title}</span>
                {option.detail ? <span id={`${key}-detail`} className="camp-choice__detail">{option.detail}</span> : null}
              </span>
              {option.amount ? <span id={`${key}-amount`} className="camp-choice__amount">{option.amount}</span> : null}
            </label>
          );
        })}
      </div>
      {error ? <p id={`${id}-error`} className="form-field__error">{error}</p> : null}
    </div>
  );
}
