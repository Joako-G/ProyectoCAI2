import { formatInstant } from '../../audit/utils/audit-format';
import { ApiError } from '../../members/services/members-api';
import type { AccountStanding, DebtorRow } from '../types/standing';

/** Backend messages are English and are never shown: each failure has its own Spanish copy. */
export const LOAD_ERROR_MESSAGE = 'No se pudo cargar la lista de morosos.';
export const HISTORY_ERROR_MESSAGE = 'No se pudo cargar el historial.';

export function describeLoadError(error: unknown): string {
  if (error instanceof ApiError && error.status === 403) return 'No tiene permiso para ver los morosos.';
  return error instanceof ApiError ? 'Intente de nuevo.' : 'No se pudo conectar con el servidor.';
}

export function describeRefreshError(error: unknown): string {
  if (error instanceof ApiError && error.status === 403) return 'No tiene permiso para actualizar la lista.';
  return 'No se pudo actualizar la lista. Intente de nuevo.';
}

const labels: Record<AccountStanding, string> = { up_to_date: 'Al día', debtor: 'Moroso', deregistered: 'De baja' };

export const standingLabel = (standing: AccountStanding) => labels[standing];

/** `de → a` of one change; the first evaluation of a member has no previous standing. */
export const changeLabel = (from: AccountStanding | null, to: AccountStanding) => `${from ? labels[from] : '—'} → ${labels[to]}`;

/** `Actualizado el 28/11/2026 12:00` on the club's clock, or the note shown before the first run. */
export const updatedLabel = (evaluatedAt: string | null) => (evaluatedAt ? `Actualizado el ${formatInstant(evaluatedAt)}` : 'Todavía no se actualizó la lista.');

/** What the WhatsApp cell shows when there is no link. */
export const noLinkLabel = (row: Pick<DebtorRow, 'numberIssue'>) => (row.numberIssue ? 'Número no válido' : '—');
