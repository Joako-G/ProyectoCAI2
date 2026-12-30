import { NETWORK_ERROR_MESSAGE } from '../../disciplines/hooks/useDisciplinesList';
import type { Discipline } from '../../disciplines/types/discipline';
import { disciplineNames } from '../../disciplines/utils/discipline-labels';
import { ApiError } from '../../members/services/members-api';
import { formatPeriod } from '../../pricing/utils/pricing-format';
import type { AccountStanding, ChargeConcept, ChargeLine, PaymentMethod } from '../types/payment';

export const PAYMENT_METHODS: ReadonlyArray<{ value: PaymentMethod; label: string }> = [
  { value: 'cash', label: 'Efectivo' },
  { value: 'debit', label: 'Débito' },
  { value: 'qr', label: 'QR' },
  { value: 'transfer', label: 'Transferencia' },
];

export const STANDING_LABEL: Record<AccountStanding, string> = {
  up_to_date: 'Al día',
  debtor: 'Deudor',
  deregistered: 'Dado de baja',
};

export function methodLabel(method: PaymentMethod): string {
  return PAYMENT_METHODS.find(({ value }) => value === method)?.label ?? method;
}

/** Stable identity of a concept; mirrors `conceptKey` in backend/src/modules/payments/account.ts. */
export function conceptKey(concept: ChargeConcept): string {
  switch (concept.kind) {
    case 'socialFee':
      return `socialFee:${concept.period}`;
    case 'activityFee':
      return `activityFee:${concept.period}:${concept.disciplineId}`;
    case 'classPass':
      return `classPass:${concept.period}:${concept.disciplineId}:${concept.quantity}`;
    default:
      return concept.kind;
  }
}

const nameOf = (disciplineId: string, disciplines: readonly Discipline[]) => disciplineNames([disciplineId], disciplines)[0];

/** `1 clase`, `2 clases`. */
export const classCount = (quantity: number) => `${quantity} ${quantity === 1 ? 'clase' : 'clases'}`;

export function conceptLabel(concept: ChargeConcept, disciplines: readonly Discipline[]): string {
  switch (concept.kind) {
    case 'socialFee':
      return `Cuota social ${formatPeriod(concept.period)}`;
    case 'activityFee':
      return `Cuota de ${nameOf(concept.disciplineId, disciplines)} ${formatPeriod(concept.period)}`;
    case 'classPass':
      return `${classCount(concept.quantity)} de ${nameOf(concept.disciplineId, disciplines)} ${formatPeriod(concept.period)}`;
    case 'enrollment':
      return 'Inscripción';
    case 'carnetReplacement':
      return 'Reposición de carnet';
  }
}

/** A line of a charge or receipt, in Spanish; surcharge, proration and the scholarship that reduced it are called out. */
export function lineLabel(line: ChargeLine, disciplines: readonly Discipline[]): string {
  const label = plainLineLabel(line, disciplines);
  return line.scholarship ? `${label} (${line.scholarship})` : label;
}

function plainLineLabel(line: ChargeLine, disciplines: readonly Discipline[]): string {
  // The server always sets `disciplineId` on activity and surcharge lines (the payments file is refused
  // otherwise); the empty fallback only satisfies the optional type and would show an empty name.
  if (line.kind === 'activitySurcharge') {
    return `Recargo por pago tardío de ${nameOf(line.disciplineId ?? '', disciplines)} ${formatPeriod(line.period)}`;
  }
  if (line.kind === 'classPass') {
    return conceptLabel({ kind: 'classPass', period: line.period, disciplineId: line.disciplineId ?? '', quantity: line.quantity ?? 0 }, disciplines);
  }
  // Both monthly fees can be halved for a member who joined after the cutoff day, so both say so.
  if (line.kind === 'activityFee' || line.kind === 'socialFee') {
    const concept: ChargeConcept =
      line.kind === 'activityFee'
        ? { kind: 'activityFee', period: line.period, disciplineId: line.disciplineId ?? '' }
        : { kind: 'socialFee', period: line.period };
    const label = conceptLabel(concept, disciplines);
    return line.prorated ? `${label} (prorrateada)` : label;
  }
  return conceptLabel({ kind: line.kind }, disciplines);
}

/** Spanish copy for a failed read (search, account, history). Backend messages are English and never shown. */
export function describeReadError(error: unknown): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  if (error.status === 403) return 'No tiene permiso para ver los pagos.';
  if (error.status === 404) return 'No se encontró el socio.';
  return 'El servidor no pudo completar la consulta.';
}

/**
 * A failed write whose outcome is unknown (network, 5xx) or whose view is stale (404, 409): re-read the
 * account. Unlike pricing, a 5xx counts too, because a payment may have been stored before the failure.
 */
export function isAmbiguousWriteFailure(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status === 404 || error.status === 409 || error.status >= 500;
}

/** Idempotency key for one prepared cobro. `randomUUID` only exists in secure contexts, so fall back to random bytes. */
export function newRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Shown instead of the payment methods when there is nothing to collect: the receipt is issued all the same. */
export const NOTHING_TO_COLLECT_MESSAGE = 'La beca cubre todo: no hay nada para cobrar. Se emite el comprobante por $ 0.';

/** Shown to a deregistered member who still owes: the old debt comes before registering again. */
export const DEREGISTERED_DEBT_MESSAGE = 'Está dado de baja. Primero debe pagar la deuda anterior; después puede reinscribirse.';

/** Spanish copy for a failed preview, payment or annulment. */
export function describePaymentError(error: unknown): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  const { status, message } = error;
  if (status === 403) return 'No tiene permiso para realizar esta operación.';
  if (status === 409) {
    // The English phrases come from ConflictError messages in backend/src/modules/payments/payment.service.ts;
    // an unknown one falls back to the generic copy below.
    // The months without activity (markActivityPause and undoActivityPause in payment.service.ts).
    if (/deregistered member cannot be marked|Inactive members have no activity fee/.test(message)) return 'El socio está dado de baja: no se puede marcar sin actividad.';
    if (/no active membership in that discipline/.test(message)) return 'El socio no cursaba esa disciplina ese mes.';
    if (/activity fee of that month is already paid/.test(message)) return 'La cuota de actividad de ese mes ya está pagada: no se puede marcar sin actividad.';
    if (/already marked without activity/.test(message)) return 'Esa disciplina ya estaba marcada sin actividad ese mes.';
    if (/has no activity fee to waive/.test(message)) return 'Ese mes no tiene cuota de actividad para perdonar.';
    if (/already settled and the mark is not from today/.test(message)) return 'Ese mes ya está saldado y la marca no es de hoy: ya no se puede deshacer.';
    if (/No mark without activity to undo/.test(message)) return 'No había una marca sin actividad para deshacer ese mes.';
    // Enrolling by class: the last days of the month ended, or its price was removed, after the screen offered it.
    if (/not combined with a scholarship/.test(message)) return 'Un socio becado no se inscribe por clase.';
    if (/scholarship is no longer granted/.test(message)) return 'Esa beca está dada de baja y ya no se otorga. Elegí otra.';
    if (/by class is not offered/.test(message)) return 'Hoy ya no se puede inscribir por clase. Desmarcá la opción para cobrar el mes.';
    if (/^Already paid/.test(message)) return 'Alguno de los conceptos ya está pagado. La cuenta se actualizó con los datos del servidor.';
    if (/^Pay the previous debt first/.test(message)) return DEREGISTERED_DEBT_MESSAGE;
    if (/re-registration payment cannot be annulled/.test(message)) return 'El pago de una reinscripción no se puede anular.';
    if (/Inactive members/.test(message)) return 'El socio está dado de baja y no puede registrar pagos.';
    if (/already annulled/.test(message)) return 'El pago ya estaba anulado.';
    if (/No tariffs/.test(message)) return 'No hay tarifas configuradas. Avise a la jefatura de secretaría.';
  }
  if (status === 404) return 'No se encontró el socio o el pago. Actualice la pantalla.';
  if (status === 400) return 'El servidor rechazó los datos. Revíselos e intente de nuevo.';
  return 'No se pudo completar la operación. Intente de nuevo.';
}
