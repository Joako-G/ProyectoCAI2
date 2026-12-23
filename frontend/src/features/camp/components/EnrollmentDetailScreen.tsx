import { useCallback, useEffect, useRef } from 'react';
import { formatIsoDate } from '../../members/utils/member-format';
import type { CampSeasonState } from '../hooks/useCampSeason';
import { useRead } from '../hooks/useRead';
import { fetchCampCharges } from '../services/camp-charge-api';
import { getCampEnrollment } from '../services/camp-enrollment-api';
import type { CampEnrollment } from '../types/enrollment';
import { formatCampPeriod, MODALITY_LABEL, TURNO_LABEL } from '../utils/camp-labels';
import { ChargeSection } from './ChargeSection';
import { MedicalSection, PurgedMedicalSection } from './MedicalSection';
import { ReadNotice } from './ReadNotice';

interface EnrollmentDetailScreenProps {
  id: string;
  season: CampSeasonState;
  onRetrySeason: () => void;
  canManage: boolean;
  canReadMedical: boolean;
  canCollect: boolean;
  canAnnul: boolean;
  onBack: () => void;
  /** `charged` says whether there is a live charge, which locks modality and start date. */
  onEdit: (enrollment: CampEnrollment, charged: boolean) => void;
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="detail-fact">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function EnrollmentFacts({ enrollment }: { enrollment: CampEnrollment }) {
  const { consent, pickupPersons } = enrollment;
  return (
    <>
      <dl className="detail-facts">
        <Fact label="DNI" value={enrollment.dni} />
        <Fact label="Fecha de nacimiento" value={formatIsoDate(enrollment.birthDate)} />
        <Fact label="Domicilio" value={enrollment.address} />
        <Fact label="Teléfono propio" value={enrollment.ownPhone ?? '—'} />
        <Fact label="Teléfono del papá" value={enrollment.fatherPhone ?? '—'} />
        <Fact label="Teléfono de la mamá" value={enrollment.motherPhone ?? '—'} />
        <Fact label="Mail" value={enrollment.email ?? '—'} />
        <Fact label="Socio" value={enrollment.memberId ? 'Sí' : 'No'} />
        <Fact label="Turno" value={TURNO_LABEL[enrollment.turno]} />
        <Fact label="Modalidad" value={MODALITY_LABEL[enrollment.modality]} />
        <Fact label="Período" value={formatCampPeriod(enrollment)} />
        <Fact label="Consentimiento firmado" value={`${consent.guardianName}, ${formatIsoDate(consent.givenOn)}`} />
      </dl>
      <h3 className="member-form__legend">Personas autorizadas a retirar</h3>
      {pickupPersons.length === 0 ? (
        <p className="payments-meta">Solo los padres.</p>
      ) : (
        <ul className="payments-owed">
          {pickupPersons.map((person) => <li key={person.dni}>{`${person.fullName} · DNI ${person.dni} · ${person.relationship}`}</li>)}
        </ul>
      )}
    </>
  );
}

function Heading({ children }: { children: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return <h2 ref={ref} tabIndex={-1} className="member-detail__name">{children}</h2>;
}

/** Container of one enrollment: its data, the medical record for who may read it, and its charge. */
export function EnrollmentDetailScreen(props: EnrollmentDetailScreenProps) {
  const { id, season, onRetrySeason, canManage, canReadMedical, canCollect, canAnnul, onBack, onEdit } = props;
  const read = useCallback(
    async (signal: AbortSignal) => {
      const [enrollment, charges] = await Promise.all([getCampEnrollment(id, signal), fetchCampCharges(id, signal)]);
      return { enrollment, charges };
    },
    [id],
  );
  const { state, reload } = useRead(read);
  const back = <button type="button" className="button button--secondary" onClick={onBack}>Volver a inscriptos</button>;

  if (state.phase !== 'ready') {
    return (
      <section className="card payments-section" aria-label="Inscripción">
        <ReadNotice state={state} loading="Cargando inscripción…" failed="No se pudo cargar la inscripción." onRetry={reload} />
        {back}
      </section>
    );
  }

  const { enrollment, charges } = state.data;
  const charged = charges.some((charge) => !charge.annulment);

  return (
    <>
      <section className="card payments-section" aria-label="Inscripción">
        <div className="member-detail__actions">
          {back}
          {canManage ? <button type="button" className="button button--primary" onClick={() => onEdit(enrollment, charged)}>Editar</button> : null}
        </div>
        <Heading>{`${enrollment.firstName} ${enrollment.lastName}`}</Heading>
        <EnrollmentFacts enrollment={enrollment} />
      </section>
      {!canReadMedical ? null : enrollment.medicalPurgedAt ? (
        <PurgedMedicalSection purgedAt={enrollment.medicalPurgedAt} />
      ) : (
        <MedicalSection enrollmentId={enrollment.id} />
      )}
      <ChargeSection
        enrollment={enrollment}
        charges={charges}
        season={season}
        canCollect={canCollect}
        canAnnul={canAnnul}
        onRetrySeason={onRetrySeason}
        onChanged={reload}
      />
    </>
  );
}
