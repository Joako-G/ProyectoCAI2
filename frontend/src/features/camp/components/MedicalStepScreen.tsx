import { useEffect, useRef, useState } from 'react';
import { saveCampMedicalRecord } from '../services/camp-enrollment-api';
import type { CampEnrollment } from '../types/enrollment';
import type { CampMedicalInput } from '../types/medical';
import { describeCampError } from '../utils/camp-labels';
import { toMedicalFormValues } from '../utils/medical-validation';
import { CampEnrollmentSteps } from './CampEnrollmentSteps';
import { MedicalForm } from './MedicalForm';

interface MedicalStepScreenProps {
  /** Already saved: a failure here never loses it nor enrolls the child twice. */
  enrollment: CampEnrollment;
  /** The record was saved, or left for later. */
  onFinish: () => void;
}

/** Container of the second step of a new enrollment. Mounted only for holders of `camp:medical`. */
export function MedicalStepScreen({ enrollment, onFinish }: MedicalStepScreenProps) {
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The previous step was left at its bottom; the focus brings the start of this one into view.
  useEffect(() => headingRef.current?.focus(), []);

  async function save(input: CampMedicalInput) {
    setSaving(true);
    setFailure(undefined);
    try {
      await saveCampMedicalRecord(enrollment.id, input);
      onFinish();
    } catch (error) {
      setFailure(describeCampError(error));
      setSaving(false);
    }
  }

  return (
    <section className="card camp-panel camp-panel--form" aria-label="Ficha médica">
      <h2 ref={headingRef} tabIndex={-1} className="camp-panel__title">{`Ficha médica de ${enrollment.firstName} ${enrollment.lastName}`}</h2>
      <CampEnrollmentSteps current={2} />
      <p className="payments-meta" role="status">La inscripción ya está guardada. Complete la ficha médica o cárguela después desde la inscripción.</p>
      <MedicalForm
        // The same person signs both parts of the paper form; it can be changed.
        initialValues={{ ...toMedicalFormValues(), signedBy: enrollment.consent.guardianName }}
        saving={saving}
        serverMessage={failure}
        cancelLabel="Cargar después"
        onSubmit={(input) => void save(input)}
        onCancel={onFinish}
      />
    </section>
  );
}
