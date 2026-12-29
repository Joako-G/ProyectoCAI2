import { NETWORK_ERROR_MESSAGE } from '../../disciplines/hooks/useDisciplinesList';
import { ApiError } from '../../members/services/members-api';
import { formatIsoDate } from '../../members/utils/member-format';
import { formatPesos } from '../../pricing/utils/pricing-format';
import type { CampRate } from '../types/camp';
import type { CampTurno } from '../types/enrollment';

export const TURNO_LABEL: Record<CampTurno, string> = { morning: 'Mañana', afternoon: 'Tarde' };
/** The hours agreed with the club; the season does not carry them. */
export const TURNO_HOURS: Record<CampTurno, string> = { morning: '8:30 a 12:30', afternoon: '14:00 a 18:00' };

/** What a price covers. */
export function rateDuration({ unit, days }: Pick<CampRate, 'unit' | 'days'>): string {
  if (unit === 'month') return 'Hasta fin de mes';
  if (unit === 'daily') return 'Cada día, de lunes a viernes';
  return days === 1 ? '1 día' : `${days} días corridos`;
}

export function ratePrice({ unit, price }: Pick<CampRate, 'unit' | 'price'>): string {
  return unit === 'daily' ? `${formatPesos(price)} por día` : formatPesos(price);
}

/** `14/12/2026 al 28/12/2026`. */
export function formatCampPeriod({ startsOn, endsOn }: { startsOn: string; endsOn: string }): string {
  return `${formatIsoDate(startsOn)} al ${formatIsoDate(endsOn)}`;
}

/** The English phrases come from the errors of backend/src/modules/camp; backend text is never shown. */
const CONFLICT_MESSAGE: ReadonlyArray<[RegExp, string]> = [
  [/already enrolled in an overlapping period/, 'Este DNI ya está inscripto en un período que se superpone.'],
  [/cannot change while the enrollment has a live charge/, 'Ya está cobrada: para cambiar modalidad o fechas, anule el cobro.'],
  [/Request id was already used/, 'Este cobro ya se registró con otros datos. Revise la inscripción.'],
  [/already charged/, 'Esta inscripción ya está cobrada.'],
  [/linked to an active member/, 'El descuento para socios requiere que la inscripción corresponda a un socio activo.'],
  [/leaves nothing to charge/, 'El descuento no deja importe a cobrar.'],
  [/no longer has a price/, 'Esta modalidad ya no tiene precio en la temporada.'],
  [/no longer available/, 'Ese descuento ya no está disponible. Actualice la pantalla.'],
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
