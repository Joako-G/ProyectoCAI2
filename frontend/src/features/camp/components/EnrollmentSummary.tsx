import { formatPesos } from '../../pricing/utils/pricing-format';
import type { CampRate } from '../types/camp';
import type { CampTurno } from '../types/enrollment';
import { formatCampPeriod, TURNO_HOURS, TURNO_LABEL } from '../utils/camp-labels';
import { campDays, listPriceOf } from '../utils/camp-rules';

interface EnrollmentSummaryProps {
  childName: string;
  turno: CampTurno | '';
  modalityName?: string;
  /** Absent when the season no longer has the price of an old enrollment. */
  rate?: CampRate;
  startsOn: string;
  /** Empty until it can be told. */
  endsOn: string;
}

/** What the form adds up to so far: who, when and for how much. */
export function EnrollmentSummary({ childName, turno, modalityName, rate, startsOn, endsOn }: EnrollmentSummaryProps) {
  const period = startsOn && endsOn >= startsOn ? { startsOn, endsOn } : undefined;
  const days = period && rate?.unit === 'daily' ? campDays(startsOn, endsOn) : undefined;
  const empty = !childName && !turno && !modalityName;

  return (
    <aside className="camp-summary" aria-label="Resumen">
      <h3 className="camp-summary__title">Resumen</h3>
      {empty ? <p className="camp-section__hint">Complete el formulario para ver la estadía y el precio.</p> : null}
      <dl className="camp-summary__facts">
        {childName ? <div><dt>Chico</dt><dd>{childName}</dd></div> : null}
        {turno ? <div><dt>Turno</dt><dd>{`${TURNO_LABEL[turno]}, ${TURNO_HOURS[turno]}`}</dd></div> : null}
        {modalityName ? <div><dt>Modalidad</dt><dd>{modalityName}</dd></div> : null}
        {period ? <div><dt>Período</dt><dd>{formatCampPeriod(period)}</dd></div> : null}
        {days ? <div><dt>Asiste</dt><dd>{days === 1 ? '1 día' : `${days} días de lunes a viernes`}</dd></div> : null}
      </dl>
      {rate && (rate.unit !== 'daily' || days) ? (
        <p className="camp-summary__price">
          <span>Precio</span>
          <strong>{formatPesos(listPriceOf(rate, { startsOn, endsOn }))}</strong>
          <small>El descuento se elige al cobrar.</small>
        </p>
      ) : null}
    </aside>
  );
}
