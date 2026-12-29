import { NETWORK_ERROR_MESSAGE } from '../../disciplines/hooks/useDisciplinesList';
import { ApiError } from '../../members/services/members-api';
import { formatIsoDate } from '../../members/utils/member-format';
import type { CampDiscount } from '../types/charge';
import type { CampModality, CampTurno } from '../types/enrollment';

export const TURNO_LABEL: Record<CampTurno, string> = { morning: 'Mañana', afternoon: 'Tarde' };
export const MODALITY_LABEL: Record<CampModality, string> = { week: 'Semana', fortnight: 'Quincena', month: 'Mes completo' };
export const DISCOUNT_LABEL: Record<CampDiscount, string> = {
  none: 'Sin descuento',
  member: 'Socio',
  agreement: 'Convenio Colegio de Arquitectos',
  cash: 'Pago en efectivo',
};

/** `14/12/2026 al 28/12/2026`. */
export function formatCampPeriod({ startsOn, endsOn }: { startsOn: string; endsOn: string }): string {
  return `${formatIsoDate(startsOn)} al ${formatIsoDate(endsOn)}`;
}

/** The English phrases come from the errors of backend/src/modules/camp; backend text is never shown. */
const CONFLICT_MESSAGE: ReadonlyArray<[RegExp, string]> = [
  [/already enrolled in an overlapping period/, 'Este DNI ya está inscripto en un período que se superpone.'],
  [/cannot change while the enrollment has a live charge/, 'Ya está cobrada: para cambiar modalidad o fechas anulá el cobro.'],
  [/Request id was already used/, 'Este cobro ya se registró con otros datos. Revise la inscripción.'],
  [/already charged/, 'Esta inscripción ya está cobrada.'],
  [/linked to an active member/, 'El descuento para socios requiere que la inscripción corresponda a un socio activo.'],
  [/leaves nothing to charge/, 'El descuento no deja importe a cobrar.'],
  [/already annulled/, 'El cobro ya estaba anulado.'],
];

/** Spanish copy for a failed read or write of enrollments, medical records and charges. */
export function describeCampError(error: unknown): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  if (error.status === 403) return 'No tiene permiso para realizar esta operación.';
  if (error.status === 404) return 'No se encontró el registro. Actualice la pantalla.';
  if (error.status === 400) return 'Revise los datos ingresados.';
  const conflict = error.status === 409 ? CONFLICT_MESSAGE.find(([phrase]) => phrase.test(error.message)) : undefined;
  return conflict?.[1] ?? 'No se pudo completar la operación. Intente de nuevo.';
}
