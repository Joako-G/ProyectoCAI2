import { hasMoneySeparator, MONEY_INPUT_MAX_LENGTH, MONEY_SEPARATOR_MESSAGE, moneyChars } from '../../../utils/input-limits';
import { FormField } from './FormField';

interface AmountFieldProps {
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}

/** A whole-peso amount: a decimal separator is flagged instead of being silently dropped. */
export function AmountField({ label, value, error, onChange }: AmountFieldProps) {
  return (
    <FormField label={label} error={error ?? (hasMoneySeparator(value) ? MONEY_SEPARATOR_MESSAGE : undefined)}>
      {(control) => (
        <input {...control} type="text" inputMode="numeric" autoComplete="off" maxLength={MONEY_INPUT_MAX_LENGTH} value={value} onChange={(event) => onChange(moneyChars(event.target.value))} />
      )}
    </FormField>
  );
}
