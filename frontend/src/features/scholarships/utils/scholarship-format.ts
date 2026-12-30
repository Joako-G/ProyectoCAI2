import { NETWORK_ERROR_MESSAGE } from '../../disciplines/hooks/useDisciplinesList';
import { ApiError } from '../../members/services/members-api';
import type { Period } from '../../payments/types/payment';
import { formatPeriod, formatPesos } from '../../pricing/utils/pricing-format';
import type { BenefitConcept, Coverage, FeeCoverage, Scholarship } from '../types/scholarship';

/** The concepts a scholarship may cover, in the order the screens show them. */
export const CONCEPTS: ReadonlyArray<{ key: BenefitConcept; label: string }> = [
  { key: 'enrollment', label: 'Inscripción' },
  { key: 'socialFee', label: 'Cuota social' },
  { key: 'activityFee', label: 'Cuota de actividad' },
  { key: 'carnetReplacement', label: 'Reposición de carnet' },
];

const isFull = ({ kind, value }: Coverage) => kind === 'percent' && value === 100;
const amountOf = ({ kind, value }: Coverage) => (kind === 'percent' ? `${value} %` : formatPesos(value));

/** `Todo`, or what is covered of each concept: `Cuota de actividad 100 %`. */
export function coverageLabel(coverage: FeeCoverage): string {
  if (CONCEPTS.every(({ key }) => isFull(coverage[key]))) return 'Todo';
  return CONCEPTS.filter(({ key }) => coverage[key].value > 0)
    .map(({ key, label }) => `${label} ${amountOf(coverage[key])}`)
    .join(', ');
}

export function durationLabel(months: number | null): string {
  if (months === null) return 'Sin vencimiento';
  if (months === 1) return 'Mensual';
  if (months === 6) return 'Semestral';
  if (months === 12) return 'Anual';
  return `${months} meses`;
}

/** `10/2026 a 09/2027`, or `Desde 10/2026, sin vencimiento`. */
export function spanLabel({ from, through }: Pick<Scholarship, 'from' | 'through'>): string {
  return through === null ? `Desde ${formatPeriod(from)}, sin vencimiento` : `${formatPeriod(from)} a ${formatPeriod(through)}`;
}

/** The last month of a scholarship that starts in `from` and lasts `months`; null when it does not expire. */
export function lastMonth(from: Period, months: number | null): Period | null {
  if (months === null) return null;
  const index = Number(from.slice(0, 4)) * 12 + Number(from.slice(5)) - 1 + months - 1;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

export type ScholarshipState = 'current' | 'upcoming' | 'ended' | 'annulled';

export const STATE_LABEL: Record<ScholarshipState, string> = {
  current: 'Vigente',
  upcoming: 'Próxima',
  ended: 'Terminada',
  annulled: 'Anulada',
};

export function scholarshipState({ from, through, annulledAt }: Pick<Scholarship, 'from' | 'through' | 'annulledAt'>, period: Period): ScholarshipState {
  if (annulledAt) return 'annulled';
  if (from > period) return 'upcoming';
  return through !== null && through < period ? 'ended' : 'current';
}

/** Spanish copy for a failed request. The backend messages are English and never shown. */
export function describeScholarshipError(error: unknown): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  const { status, message, fieldErrors } = error;
  if (status === 403) return 'No tiene permiso para realizar esta operación.';
  if (status === 409) {
    // The English phrases come from the ConflictErrors of backend/src/modules/scholarships.
    if (/name already exists/.test(message)) return 'Ya existe una beca con ese nombre.';
    if (/already has a scholarship/.test(message)) return 'El socio ya tiene una beca en alguno de esos meses.';
    if (/no longer granted/.test(message)) return 'Esa beca está dada de baja y ya no se otorga.';
    if (/Inactive members/.test(message)) return 'El socio está dado de baja: no se le puede otorgar una beca.';
    if (/already annulled/.test(message)) return 'La beca ya estaba anulada.';
    if (/already (in)?active/.test(message)) return 'La beca ya había cambiado de estado. Actualizá la pantalla.';
  }
  if (status === 404) return 'La beca o el socio ya no existen. Actualizá la pantalla.';
  if (status === 400) {
    if (fieldErrors.from) return 'Revisá el primer mes: tiene que empezar, a más tardar, dentro de los próximos doce meses.';
    if (fieldErrors.through) return 'Revisá el último mes: no puede ser anterior al primero, y para finalizar tiene que ser anterior al vencimiento actual.';
    return 'El servidor rechazó los datos. Revisalos e intentá de nuevo.';
  }
  return 'No se pudo completar la operación. Intentá de nuevo.';
}
