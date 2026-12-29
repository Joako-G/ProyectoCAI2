import { useCallback, useEffect, useRef } from 'react';
import { calculateAge, formatAge, formatIsoDate } from '../../members/utils/member-format';
import type { CampSeasonState } from '../hooks/useCampSeason';
import { useRead } from '../hooks/useRead';
import { fetchCampCharges } from '../services/camp-charge-api';
import { getCampEnrollment } from '../services/camp-enrollment-api';
import type { CampEnrollment } from '../types/enrollment';
import { formatCampPeriod, MODALITY_LABEL, TURNO_LABEL } from '../utils/camp-labels';
import { stayStatus } from '../utils/camp-list';
import { ChargeChip } from './ChargeChip';
import { ChargeSection } from './ChargeSection';
import { MedicalSection, PurgedMedicalSection } from './MedicalSection';
import { ReadNotice } from './ReadNotice';

interface EnrollmentDetailScreenProps {
  id: string;
  /** The club's date. */
  today: string;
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

function FactGroup({ title, facts }: { title: string; facts: ReadonlyArray<readonly [label: string, value: string]> }) {
  return (
    <div className="camp-record__group">
      <h3>{title}</h3>
      <dl className="camp-record__facts">
        {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </div>
  );
}

function EnrollmentFacts({ enrollment }: { enrollment: CampEnrollment }) {
  const { consent, pickupPersons } = enrollment;
  return (
    <>
      <FactGroup
        title="Colonia"
        facts={[
          ['Turno', TURNO_LABEL[enrollment.turno]],
          ['Modalidad', MODALITY_LABEL[enrollment.modality]],
          ['Período', formatCampPeriod(enrollment)],
          ['Consentimiento firmado', `${consent.guardianName}, ${formatIsoDate(consent.givenOn)}`],
        ]}
      />
      <FactGroup
        title="Datos del chico"
        facts={[
          ['DNI', enrollment.dni],
          ['Fecha de nacimiento', formatIsoDate(enrollment.birthDate)],
          ['Domicilio', enrollment.address],
          ['Socio', enrollment.memberId ? 'Sí' : 'No'],
        ]}
      />
      <FactGroup
        title="Contacto"
        facts={[
          ['Teléfono de la mamá', enrollment.motherPhone ?? '—'],
          ['Teléfono del papá', enrollment.fatherPhone ?? '—'],
          ['Teléfono propio', enrollment.ownPhone ?? '—'],
          ['Mail', enrollment.email ?? '—'],
        ]}
      />
      <div className="camp-record__group">
        <h3>Personas autorizadas a retirar</h3>
        {pickupPersons.length === 0 ? (
          <p className="payments-meta">Solo los padres.</p>
        ) : (
          <ul className="payments-owed">
            {pickupPersons.map((person) => <li key={person.dni}>{`${person.fullName} · DNI ${person.dni} · ${person.relationship}`}</li>)}
          </ul>
        )}
      </div>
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
  const { id, today, season, onRetrySeason, canManage, canReadMedical, canCollect, canAnnul, onBack, onEdit } = props;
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
    <div className="camp-record">
      <div className="camp-record__grid">
        <div className="camp-record__main">
          <section className="card payments-section" aria-label="Inscripción">
            <div className="camp-record__head">
              <div>
                <Heading>{`${enrollment.firstName} ${enrollment.lastName}`}</Heading>
                <p className="camp-record__status">
                  <span>{formatAge(calculateAge(enrollment.birthDate, today))}</span>
                  <span>{stayStatus(enrollment, today)}</span>
                  <ChargeChip charged={charged} />
                </p>
              </div>
              <div className="member-detail__actions">
                {back}
                {canManage ? <button type="button" className="button button--primary" onClick={() => onEdit(enrollment, charged)}>Editar</button> : null}
              </div>
            </div>
            <EnrollmentFacts enrollment={enrollment} />
          </section>
          {!canReadMedical ? null : enrollment.medicalPurgedAt ? (
            <PurgedMedicalSection purgedAt={enrollment.medicalPurgedAt} />
          ) : (
            <MedicalSection enrollmentId={enrollment.id} />
          )}
        </div>
        <ChargeSection
          enrollment={enrollment}
          charges={charges}
          season={season}
          canCollect={canCollect}
          canAnnul={canAnnul}
          onRetrySeason={onRetrySeason}
          onChanged={reload}
        />
      </div>
    </div>
  );
}
