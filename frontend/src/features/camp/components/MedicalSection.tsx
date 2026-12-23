import { useCallback, useState } from 'react';
import { clubDay, formatDay } from '../../audit/utils/audit-format';
import { useRead } from '../hooks/useRead';
import { fetchCampMedicalRecord, saveCampMedicalRecord } from '../services/camp-enrollment-api';
import type { CampMedicalInput, CampMedicalRecord } from '../types/medical';
import { describeCampError } from '../utils/camp-labels';
import { MEDICAL_QUESTIONS, toMedicalFormValues } from '../utils/medical-validation';
import { MedicalForm } from './MedicalForm';
import { ReadNotice } from './ReadNotice';

function MedicalFacts({ record }: { record: CampMedicalRecord }) {
  const facts: Array<[string, string]> = [
    ['Grupo y factor sanguíneo', record.bloodType || '—'],
    ...MEDICAL_QUESTIONS.map((question): [string, string] => {
      if (!record[question.answer]) return [question.label, 'No'];
      return [question.label, 'detail' in question ? `Sí: ${record[question.detail]}` : 'Sí'];
    }),
    ['Recomendaciones de salud', record.healthRecommendations || '—'],
    ['Firmado por', record.signedBy],
  ];
  return (
    <dl className="detail-facts">
      {facts.map(([label, value]) => (
        <div className="detail-fact" key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}

/** "Ficha médica" of an enrollment whose record was deleted: nothing to read, load or edit. */
export function PurgedMedicalSection({ purgedAt }: { purgedAt: string }) {
  return (
    <section className="card payments-section" aria-label="Ficha médica">
      <h2 className="payments-section__title">Ficha médica</h2>
      <p className="payments-meta">{`La ficha médica se borró al terminar la temporada (${formatDay(clubDay(new Date(purgedAt)))}).`}</p>
    </section>
  );
}

/** "Ficha médica". Mounted only for holders of `camp:medical`, so nobody else even fetches it. */
export function MedicalSection({ enrollmentId }: { enrollmentId: string }) {
  const read = useCallback((signal: AbortSignal) => fetchCampMedicalRecord(enrollmentId, signal), [enrollmentId]);
  const { state, reload, replace } = useRead(read);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();

  async function save(input: CampMedicalInput) {
    setSaving(true);
    setFailure(undefined);
    try {
      replace(await saveCampMedicalRecord(enrollmentId, input));
      setEditing(false);
    } catch (error) {
      setFailure(describeCampError(error));
    }
    setSaving(false);
  }

  function body() {
    if (state.phase !== 'ready') {
      return <ReadNotice state={state} loading="Cargando ficha médica…" failed="No se pudo cargar la ficha médica." onRetry={reload} />;
    }
    const record = state.data;
    if (editing) {
      return (
        <MedicalForm
          initialValues={toMedicalFormValues(record)}
          saving={saving}
          serverMessage={failure}
          onSubmit={(input) => void save(input)}
          onCancel={() => {
            setFailure(undefined);
            setEditing(false);
          }}
        />
      );
    }
    return (
      <>
        {record ? <MedicalFacts record={record} /> : <p className="payments-meta">Todavía no se cargó la ficha médica.</p>}
        <div className="member-form__actions">
          <button type="button" className="button button--secondary" onClick={() => setEditing(true)}>
            {record ? 'Editar ficha médica' : 'Cargar ficha médica'}
          </button>
        </div>
      </>
    );
  }

  return (
    <section className="card payments-section" aria-label="Ficha médica">
      <h2 className="payments-section__title">Ficha médica</h2>
      {body()}
    </section>
  );
}
