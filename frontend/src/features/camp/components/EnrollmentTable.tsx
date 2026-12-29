import { calculateAge, formatAge, formatIsoDate } from '../../members/utils/member-format';
import type { CampSeason } from '../types/camp';
import type { CampEnrollment } from '../types/enrollment';
import { formatCampPeriod, MODALITY_LABEL, TURNO_LABEL } from '../utils/camp-labels';
import { seasonMark, stayBar, stayStatus } from '../utils/camp-list';
import { ChargeChip } from './ChargeChip';

interface EnrollmentTableProps {
  enrollments: CampEnrollment[];
  charged: ReadonlySet<string>;
  /** The bars need it; without it the stay is told only with its dates. */
  season?: CampSeason;
  today: string;
  onOpen: (id: string) => void;
}

/** The stay drawn over the whole season, with a mark on today. Decorative: the dates are written below it. */
function SeasonBar({ enrollment, season, today }: { enrollment: CampEnrollment; season: CampSeason; today: string }) {
  const bar = stayBar(enrollment, season);
  const mark = seasonMark(today, season);
  return (
    <span className="camp-stay__track" aria-hidden="true">
      {bar ? <span className={`camp-stay__bar camp-stay__bar--${enrollment.turno}`} style={{ left: `${bar.left}%`, width: `${bar.width}%` }} /> : null}
      {mark === undefined ? null : <span className="camp-stay__today" style={{ left: `${mark}%` }} />}
    </span>
  );
}

/** Presentational: one row per child; on a narrow card each row becomes a tile. */
export function EnrollmentTable({ enrollments, charged, season, today, onOpen }: EnrollmentTableProps) {
  return (
    <table className="members-table camp-register">
      <caption className="visually-hidden">Inscriptos a la colonia</caption>
      <thead>
        <tr className="table-head">
          <th scope="col">Chico</th>
          <th scope="col">Turno</th>
          <th scope="col">
            Estadía
            {season ? (
              <span className="camp-stay__scale" aria-hidden="true">
                <span>{formatIsoDate(season.startDate).slice(0, 5)}</span>
                <span>{formatIsoDate(season.endDate).slice(0, 5)}</span>
              </span>
            ) : null}
          </th>
          <th scope="col">Socio</th>
          <th scope="col">Cobro</th>
        </tr>
      </thead>
      <tbody>
        {enrollments.map((enrollment) => (
          <tr key={enrollment.id} className="members-table__row--clickable" onClick={() => onOpen(enrollment.id)}>
            <td className="camp-register__child">
              {/* The click reaches the row; the button makes it reachable by keyboard. */}
              <button type="button" className="members-table__name members-table__name-button">
                {enrollment.firstName} {enrollment.lastName}
              </button>
              <span className="camp-register__meta">
                <span>{formatAge(calculateAge(enrollment.birthDate, today))}</span>
                <span className="camp-register__dni"><span>DNI</span> <span>{enrollment.dni}</span></span>
              </span>
            </td>
            <td className="camp-register__turno">
              <span className={`camp-turno camp-turno--${enrollment.turno}`}>{TURNO_LABEL[enrollment.turno]}</span>
            </td>
            <td className="camp-register__stay">
              {season ? <SeasonBar enrollment={enrollment} season={season} today={today} /> : null}
              <span className="camp-stay__dates">{formatCampPeriod(enrollment)}</span>
              <span className="camp-stay__facts">
                <span>{MODALITY_LABEL[enrollment.modality]}</span>
                <span>{stayStatus(enrollment, today)}</span>
              </span>
            </td>
            <td className="camp-register__member" data-testid="member">
              <span className="camp-register__inline-label" aria-hidden="true">Socio: </span>
              {enrollment.memberId ? 'Sí' : 'No'}
            </td>
            <td className="camp-register__charge" data-testid="charged"><ChargeChip charged={charged.has(enrollment.id)} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
