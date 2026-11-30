import { NETWORK_ERROR_MESSAGE } from '../../disciplines/hooks/useDisciplinesList';
import { ApiError } from '../../members/services/members-api';
import type { RentalAgreement } from '../types/rental';

/** A rent can be recorded from this many months before the current one... */
const MONTHS_BACK = 12;
/** ...up to this many after it. Mirrors backend/src/modules/rentals/rental.charge.service.ts. */
const MONTHS_AHEAD = 3;

const pad = (value: number) => String(value).padStart(2, '0');

/** The month of `now` as `YYYY-MM`, by the local calendar. */
export function currentPeriod(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
}

/** Today as `YYYY-MM-DD`, by the local calendar. */
export function todayIso(now: Date): string {
  return `${currentPeriod(now)}-${pad(now.getDate())}`;
}

/** The months a rent can be recorded for, oldest first. */
export function chargePeriods(now: Date): string[] {
  return Array.from({ length: MONTHS_BACK + MONTHS_AHEAD + 1 }, (_, index) => {
    const month = new Date(now.getFullYear(), now.getMonth() - MONTHS_BACK + index, 1);
    return currentPeriod(month);
  });
}

/** The active agreement of a tenant for a space, which suggests the amount of a charge. */
export function agreementFor(agreements: readonly RentalAgreement[], tenantId: string, spaceId: string): RentalAgreement | undefined {
  if (!tenantId || !spaceId) return undefined;
  return agreements.find((agreement) => agreement.active && agreement.tenantId === tenantId && agreement.spaceId === spaceId);
}

/** The whole pesos typed in an amount field, or undefined when it is empty, zero or has a decimal separator. */
export function parseAmount(text: string): number | undefined {
  if (!/^\d+$/.test(text)) return undefined;
  const amount = Number(text);
  return amount >= 1 && Number.isSafeInteger(amount) ? amount : undefined;
}

/** Spanish copy for the fields of a rejected request, by the field names of the backend. */
const FIELD_MESSAGE: Record<string, string> = {
  name: 'Ingrese el nombre.',
  contact: 'El contacto es demasiado largo.',
  taxId: 'Ingrese un DNI (7 u 8 dígitos) o un CUIT (11 dígitos).',
  tenantId: 'Elija el inquilino.',
  spaceId: 'Elija el espacio.',
  period: 'Elija un mes dentro del rango permitido.',
  amount: 'Ingrese el importe en pesos.',
  monthlyAmount: 'Ingrese un importe entero de pesos.',
  method: 'Elija el medio de pago.',
  transferReference: 'La referencia bancaria es demasiado larga (máximo 100 caracteres).',
  transferDate: 'La fecha de la transferencia no es válida.',
  reason: 'Indique el motivo de la anulación.',
};

export interface RentalFailure {
  message: string;
  /** Messages for the fields the server rejected, by field name. */
  fieldErrors: Record<string, string>;
}

function fieldMessage(field: string, serverMessage: string): string | undefined {
  if (field === 'amount' && /no active agreement/.test(serverMessage)) return 'Ingrese el importe en pesos: este inquilino no tiene un convenio activo para este espacio.';
  if (field === 'transferDate' && /future/.test(serverMessage)) return 'La fecha de la transferencia no puede ser futura.';
  return FIELD_MESSAGE[field];
}

/**
 * Spanish copy for a failed rental request. The English phrases come from the errors of
 * backend/src/modules/rentals (rental.catalog.service.ts, rental.charge.service.ts and rental.validation.ts);
 * backend text is never shown.
 */
export function describeRentalError(error: unknown): RentalFailure {
  const failure = (message: string): RentalFailure => ({ message, fieldErrors: {} });
  if (!(error instanceof ApiError)) return failure(NETWORK_ERROR_MESSAGE);
  const { status, message } = error;
  if (status === 403) return failure('No tiene permiso para realizar esta operación.');
  if (status === 409) {
    if (/already charged/.test(message)) return failure('Ese mes ya está cobrado para este inquilino y espacio.');
    if (/^(The )?[Tt]enant is inactive/.test(message)) return failure('El inquilino está inactivo.');
    if (/^(The )?[Ss]pace is inactive/.test(message)) return failure('El espacio está inactivo.');
    if (/^(The )?[Aa]greement is inactive/.test(message)) return failure('El convenio está inactivo.');
    if (/space with this name already exists/.test(message)) return failure('Ya existe un espacio con ese nombre.');
    if (/already has an active agreement/.test(message)) return failure('Este inquilino ya tiene un convenio activo para este espacio.');
    if (/Request id was already used/.test(message)) return failure('Este cobro ya se registró con otros datos. Revise el historial y vuelva a cargarlo.');
    if (/is already (active|inactive)/.test(message)) return failure(`El registro ya estaba ${/already active/.test(message) ? 'activo' : 'inactivo'}. Actualice la pantalla.`);
    if (/already annulled/.test(message)) return failure('El alquiler ya estaba anulado.');
  }
  if (status === 404) return failure('No se encontró el registro. Actualice la pantalla.');
  if (status === 400) {
    const fieldErrors = Object.fromEntries(
      Object.entries(error.fieldErrors).flatMap(([field, serverMessage]) => {
        const text = fieldMessage(field, serverMessage);
        return text ? [[field, text]] : [];
      }),
    );
    return { message: 'Revise los datos ingresados.', fieldErrors };
  }
  return failure('No se pudo completar la operación. Intente de nuevo.');
}

/** An 11-digit CUIT/CUIL as `XX-XXXXXXXX-X`; a DNI or anything else is shown as typed. */
export function formatTaxId(taxId: string): string {
  return /^\d{11}$/.test(taxId) ? `${taxId.slice(0, 2)}-${taxId.slice(2, 10)}-${taxId.slice(10)}` : taxId;
}
