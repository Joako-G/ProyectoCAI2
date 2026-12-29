import { useState } from 'react';
import { todayInClub } from '../../members/utils/member-format';
import { useCampSeason } from '../hooks/useCampSeason';
import type { CampEnrollment } from '../types/enrollment';
import { NO_LIST_FILTERS } from '../utils/camp-list';
import { EnrollmentDetailScreen } from './EnrollmentDetailScreen';
import { EnrollmentFormScreen } from './EnrollmentFormScreen';
import { EnrollmentList } from './EnrollmentList';
import { MedicalStepScreen } from './MedicalStepScreen';
import { TurnoListScreen } from './TurnoListScreen';

export interface EnrollmentsPanelProps {
  /** `camp:manage`: create and edit enrollments (and the season). */
  canManage: boolean;
  /** `camp:medical`: without it the medical record is neither fetched nor shown. */
  canReadMedical: boolean;
  /** `payments:collect`. */
  canCollect: boolean;
  /** `payments:annul`. */
  canAnnul: boolean;
  /** Who prints a list, for its letterhead. */
  issuedBy?: string;
}

type Screen =
  | { kind: 'list' }
  | { kind: 'new' }
  | { kind: 'medical'; enrollment: CampEnrollment }
  | { kind: 'print' }
  | { kind: 'detail'; id: string }
  | { kind: 'edit'; enrollment: CampEnrollment; charged: boolean };

/** Container of "Inscriptos": moves between the list, the form and the detail; the filters survive the trip. */
export function EnrollmentsPanel({ canManage, canReadMedical, canCollect, canAnnul, issuedBy }: EnrollmentsPanelProps) {
  const [screen, setScreen] = useState<Screen>({ kind: 'list' });
  const [filters, setFilters] = useState(NO_LIST_FILTERS);
  // The season prices the charge and bounds the start date.
  const season = useCampSeason();
  const seasonData = season.state.phase === 'ready' ? season.state.season : undefined;
  const today = todayInClub();

  if (screen.kind === 'new' || screen.kind === 'edit') {
    const editing = screen.kind === 'edit' ? screen : undefined;
    const medicalNext = !editing && canReadMedical;
    return (
      <EnrollmentFormScreen
        enrollment={editing?.enrollment}
        periodLocked={editing?.charged ?? false}
        medicalNext={medicalNext}
        season={season.state}
        onRetrySeason={season.reload}
        today={today}
        onSaved={(saved) => setScreen(medicalNext ? { kind: 'medical', enrollment: saved } : { kind: 'detail', id: saved.id })}
        onCancel={() => setScreen(editing ? { kind: 'detail', id: editing.enrollment.id } : { kind: 'list' })}
      />
    );
  }

  if (screen.kind === 'medical') {
    const { enrollment } = screen;
    return <MedicalStepScreen enrollment={enrollment} onFinish={() => setScreen({ kind: 'detail', id: enrollment.id })} />;
  }

  if (screen.kind === 'print') {
    return <TurnoListScreen initialTurno={filters.turno || 'morning'} today={today} issuedBy={issuedBy} onBack={() => setScreen({ kind: 'list' })} />;
  }

  if (screen.kind === 'detail') {
    return (
      <EnrollmentDetailScreen
        id={screen.id}
        today={today}
        season={season.state}
        onRetrySeason={season.reload}
        canManage={canManage}
        canReadMedical={canReadMedical}
        canCollect={canCollect}
        canAnnul={canAnnul}
        onBack={() => setScreen({ kind: 'list' })}
        onEdit={(enrollment, charged) => setScreen({ kind: 'edit', enrollment, charged })}
      />
    );
  }

  return (
    <EnrollmentList
      filters={filters}
      today={today}
      season={seasonData}
      canManage={canManage}
      onFilter={setFilters}
      onNew={() => setScreen({ kind: 'new' })}
      onPrint={() => setScreen({ kind: 'print' })}
      onOpen={(id) => setScreen({ kind: 'detail', id })}
    />
  );
}
