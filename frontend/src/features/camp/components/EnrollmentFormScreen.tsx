import { useState } from 'react';
import { ApiError } from '../../members/services/members-api';
import { createCampEnrollment, updateCampEnrollment } from '../services/camp-enrollment-api';
import type { CampSeasonState } from '../hooks/useCampSeason';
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
  season: CampSeasonState;
  onRetrySeason: () => void;
  today: string;
  onSaved: (enrollment: CampEnrollment) => void;
  onCancel: () => void;
}

/** Container: owns the request of the shared create / edit form. */
export function EnrollmentFormScreen({ enrollment, periodLocked, medicalNext, season, onRetrySeason, today, onSaved, onCancel }: EnrollmentFormScreenProps) {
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
    <section className="card camp-panel camp-panel--form" aria-label={enrollment ? 'Editar inscripción' : 'Nueva inscripción'}>
      <h2 className="camp-panel__title">{enrollment ? 'Editar inscripción' : 'Nueva inscripción'}</h2>
      {medicalNext ? <CampEnrollmentSteps current={1} /> : null}
      <EnrollmentForm
        initialValues={enrollment ? toEnrollmentFormValues(enrollment) : emptyEnrollmentForm(today)}
        stored={enrollment}
        periodLocked={periodLocked}
        season={season}
        onRetrySeason={onRetrySeason}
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
