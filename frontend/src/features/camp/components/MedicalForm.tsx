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
import { CampSection } from './CampSection';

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
    <form ref={formRef} className="member-form member-form--desk camp-form" noValidate onSubmit={handleSubmit}>
      <CampSection title="Preguntas de salud" hint="Responda todas las preguntas. Solo son opcionales los datos que lo dicen." disabled={saving}>
        <div className="camp-questions">
          {MEDICAL_QUESTIONS.map((question) => {
            const labelId = `${idPrefix}-${question.answer}-label`;
            return (
              <div key={question.answer} className="camp-question">
                <span id={labelId} className="camp-question__label">{question.label}</span>
                <div className="camp-question__answers" role="group" aria-labelledby={labelId}>
                  {[true, false].map((option) => (
                    <label key={String(option)} className="camp-question__option">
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
                {'detail' in question && values[question.answer] === true ? (
                  <CampField wide label={question.detailLabel} value={values[question.detail]} maxLength={MAX_MEDICAL_TEXT_LENGTH} error={errors[question.detail]} required onChange={(value) => change(question.detail, value)} />
                ) : null}
              </div>
            );
          })}
        </div>
      </CampSection>
      <CampSection title="Otros datos y firma" disabled={saving}>
        <div className="camp-grid">
          <CampField label="Grupo y factor sanguíneo (opcional)" value={values.bloodType} maxLength={MAX_BLOOD_TYPE_LENGTH} onChange={(value) => change('bloodType', value)} />
          <CampField label="Firmado por" value={values.signedBy} maxLength={MAX_SIGNATURE_LENGTH} error={errors.signedBy} required onChange={(value) => change('signedBy', value)} />
          <CampField wide label="Recomendaciones de salud (opcional)" value={values.healthRecommendations} maxLength={MAX_MEDICAL_TEXT_LENGTH} onChange={(value) => change('healthRecommendations', value)} />
        </div>
      </CampSection>
      {serverMessage ? <p className="form-alert" role="alert">{serverMessage}</p> : null}
      <div className="member-form__actions">
        <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>{cancelLabel}</button>
        <button type="submit" className="button button--primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar ficha médica'}</button>
      </div>
    </form>
  );
}
