import { NETWORK_ERROR_MESSAGE } from '../../disciplines/hooks/useDisciplinesList';
import type { Discipline } from '../../disciplines/types/discipline';
import { ApiError } from '../../members/services/members-api';

/** Shown when the DNI typed to filter the history or to charge cannot be a DNI. */
export const DNI_FILTER_MESSAGE = 'Ingrese un DNI de 7 u 8 dígitos.';

/** The disciplines a trial class can be charged in: active and with a trial class price. */
export function chargeableDisciplines(disciplines: readonly Discipline[]): Discipline[] {
  return disciplines.filter((discipline) => discipline.status === 'active' && discipline.trialClassPrice !== undefined);
}

/** Spanish copy for the fields of a rejected charge, by the field names of the backend. */
const FIELD_MESSAGE: Record<string, string> = {
  dni: DNI_FILTER_MESSAGE,
  firstName: 'Ingrese el nombre.',
  lastName: 'Ingrese el apellido.',
  disciplineId: 'Elija una disciplina.',
  method: 'Elija el medio de pago.',
};

export interface TrialClassFailure {
  message: string;
  /** Messages for the fields the server rejected, by field name. */
  fieldErrors: Record<string, string>;
}

/**
 * Spanish copy for a failed charge, listing or annulment. The English phrases come from the errors of
 * backend/src/modules/trialclasses (trial-class.service.ts and trial-class.validation.ts); backend text is never shown.
 */
export function describeTrialClassError(error: unknown): TrialClassFailure {
  const failure = (message: string): TrialClassFailure => ({ message, fieldErrors: {} });
  if (!(error instanceof ApiError)) return failure(NETWORK_ERROR_MESSAGE);
  const { status, message } = error;
  if (status === 403) return failure('No tiene permiso para realizar esta operación.');
  if (status === 409) {
    const limit = /^Trial class limit reached: (\d+) per person/.exec(message);
    if (limit) {
      const count = Number(limit[1]);
      return failure(`Esta persona ya tomó ${count} ${count === 1 ? 'clase' : 'clases'} de prueba de esta disciplina.`);
    }
    if (/no trial class price/.test(message)) return failure('Esta disciplina no tiene precio de clase de prueba. Avise a la jefatura de secretaría.');
    if (/discipline is inactive/.test(message)) return failure('Esta disciplina está inactiva: no admite clases de prueba.');
    if (/Request id was already used/.test(message)) return failure('Este cobro ya se registró con otros datos. Revise el historial y vuelva a cargarlo.');
    if (/already annulled/.test(message)) return failure('La clase de prueba ya estaba anulada.');
  }
  if (status === 404) return failure('No se encontró la clase de prueba. Actualice la pantalla.');
  if (status === 400) {
    const fieldErrors = Object.fromEntries(Object.keys(error.fieldErrors).flatMap((field) => (FIELD_MESSAGE[field] ? [[field, FIELD_MESSAGE[field]]] : [])));
    return { message: 'Revise los datos ingresados.', fieldErrors };
  }
  return failure('No se pudo completar la operación. Intente de nuevo.');
}

/** A definitive refusal (4xx) is final, so the next attempt may start a new charge; a network or server failure may have stored it. */
export function isDefinitiveRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500;
}
