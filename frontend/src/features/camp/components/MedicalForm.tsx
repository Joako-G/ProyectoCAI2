import { useId, useState, type FormEvent } from 'react';
import { useFocusFirstError } from '../hooks/useFocusFirstError';
import type { CampMedicalInput } from '../types/medical';
import {
  MAX_BLOOD_TYPE_LENGTH,
  MAX_MEDICAL_TEXT_LENGTH,
  MAX_SIGNATURE_LENGTH,
  MEDICAL_QUESTIONS,
  validateMedicalForm,
  type MedicalFormErrors,
  type MedicalFormValues,
} from '../utils/medical-validation';
import { CampField } from './CampField';

interface MedicalFormProps {
  initialValues: MedicalFormValues;
  saving: boolean;
  serverMessage?: string;
  /** Defaults to "Cancelar". */
  cancelLabel?: string;
  onSubmit: (input: CampMedicalInput) => void;
  onCancel: () => void;
}

/** The questions of the paper medical record. Every yes or no must be answered. */
export function MedicalForm({ initialValues, saving, serverMessage, cancelLabel = 'Cancelar', onSubmit, onCancel }: MedicalFormProps) {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<MedicalFormErrors>({});
  const idPrefix = useId();
  const { formRef, focusFirstError } = useFocusFirstError();

  const change = (name: keyof MedicalFormValues, value: string | boolean) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const result = validateMedicalForm(values);
    setErrors(result.errors);
    if (result.input) onSubmit(result.input);
    else focusFirstError();
  }

  return (
    <form ref={formRef} className="member-form member-form--desk" noValidate onSubmit={handleSubmit}>
      <p className="member-form__hint">Responda todas las preguntas. Solo son opcionales los datos que lo dicen.</p>
      <fieldset className="member-form__section" disabled={saving}>
        <div className="member-form__grid">
          <CampField label="Grupo y factor sanguíneo (opcional)" value={values.bloodType} maxLength={MAX_BLOOD_TYPE_LENGTH} onChange={(value) => change('bloodType', value)} />
          {MEDICAL_QUESTIONS.map((question) => (
            <div key={question.answer}>
              <fieldset className="member-form__section">
                <legend className="form-field__label">{question.label}</legend>
                <div className="check-group">
                  {[true, false].map((option) => (
                    <label key={String(option)} className="check-group__option">
                      <input
                        type="radio"
                        name={`${idPrefix}-${question.answer}`}
                        checked={values[question.answer] === option}
                        aria-invalid={errors[question.answer] ? true : undefined}
                        onChange={() => change(question.answer, option)}
                      />
                      <span>{option ? 'Sí' : 'No'}</span>
                    </label>
                  ))}
                </div>
                {errors[question.answer] ? <p className="form-field__error">{errors[question.answer]}</p> : null}
              </fieldset>
              {'detail' in question && values[question.answer] === true ? (
                <CampField label={question.detailLabel} value={values[question.detail]} maxLength={MAX_MEDICAL_TEXT_LENGTH} error={errors[question.detail]} required onChange={(value) => change(question.detail, value)} />
              ) : null}
            </div>
          ))}
          <CampField label="Recomendaciones de salud (opcional)" value={values.healthRecommendations} maxLength={MAX_MEDICAL_TEXT_LENGTH} onChange={(value) => change('healthRecommendations', value)} />
          <CampField label="Firmado por" value={values.signedBy} maxLength={MAX_SIGNATURE_LENGTH} error={errors.signedBy} required onChange={(value) => change('signedBy', value)} />
        </div>
      </fieldset>
      {serverMessage ? <p className="form-alert" role="alert">{serverMessage}</p> : null}
      <div className="member-form__actions">
        <button type="submit" className="button button--primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar ficha médica'}</button>
        <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>{cancelLabel}</button>
      </div>
    </form>
  );
}
