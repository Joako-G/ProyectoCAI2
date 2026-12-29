import { useState } from 'react';
import { ApiError } from '../../members/services/members-api';
import { createCampEnrollment, updateCampEnrollment } from '../services/camp-enrollment-api';
import type { CampSeason } from '../types/camp';
import type { CampEnrollment, CampEnrollmentInput, NewCampEnrollmentInput } from '../types/enrollment';
import { describeCampError } from '../utils/camp-labels';
import {
  emptyEnrollmentForm,
  toEnrollmentFormValues,
  translateEnrollmentFieldErrors,
  type EnrollmentFormErrors,
} from '../utils/enrollment-validation';
import { CampEnrollmentSteps } from './CampEnrollmentSteps';
import { EnrollmentForm } from './EnrollmentForm';

interface EnrollmentFormScreenProps {
  /** The enrollment being edited; absent for a new one. */
  enrollment?: CampEnrollment;
  /** A live charge locks the modality and the start date. */
  periodLocked: boolean;
  /** A new enrollment goes on to the medical record, so it is the first of two steps. */
  medicalNext: boolean;
  season?: CampSeason;
  today: string;
  onSaved: (enrollment: CampEnrollment) => void;
  onCancel: () => void;
}

/** Container: owns the request of the shared create / edit form. */
export function EnrollmentFormScreen({ enrollment, periodLocked, medicalNext, season, today, onSaved, onCancel }: EnrollmentFormScreenProps) {
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<{ message: string; fieldErrors: EnrollmentFormErrors }>();

  async function save(input: CampEnrollmentInput | NewCampEnrollmentInput) {
    setSaving(true);
    setFailure(undefined);
    try {
      onSaved(enrollment ? await updateCampEnrollment(enrollment.id, input) : await createCampEnrollment(input as NewCampEnrollmentInput));
    } catch (error) {
      const fieldErrors = error instanceof ApiError ? translateEnrollmentFieldErrors(error.fieldErrors) : {};
      setFailure({ message: describeCampError(error), fieldErrors });
      setSaving(false);
    }
  }

  return (
    <section className="card payments-section" aria-label={enrollment ? 'Editar inscripción' : 'Nueva inscripción'}>
      <h2 className="payments-section__title">{enrollment ? 'Editar inscripción' : 'Nueva inscripción'}</h2>
      {medicalNext ? <CampEnrollmentSteps current={1} /> : null}
      <EnrollmentForm
        initialValues={enrollment ? toEnrollmentFormValues(enrollment) : emptyEnrollmentForm(today)}
        isNew={!enrollment}
        storedStartsOn={enrollment?.startsOn}
        storedEndsOn={enrollment?.endsOn}
        storedBirthDate={enrollment?.birthDate}
        periodLocked={periodLocked}
        season={season}
        today={today}
        saving={saving}
        serverErrors={failure?.fieldErrors}
        serverMessage={failure?.message}
        submitLabel={medicalNext ? 'Guardar y continuar' : 'Guardar inscripción'}
        onSubmit={(input) => void save(input)}
        onCancel={onCancel}
      />
    </section>
  );
}
