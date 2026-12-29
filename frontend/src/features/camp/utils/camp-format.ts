import { NETWORK_ERROR_MESSAGE } from '../../disciplines/hooks/useDisciplinesList';
import { ApiError } from '../../members/services/members-api';

/** Spanish copy for a failed save of the season. The backend messages are English and are never shown. */
export function describeSeasonSaveError(error: unknown): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  if (error.status === 403) return 'No tiene permiso para modificar la colonia.';
  if (error.status === 400) return 'El servidor rechazó los valores ingresados. Revíselos e intente de nuevo.';
  return 'No se pudo guardar el cambio. Intente de nuevo.';
}
