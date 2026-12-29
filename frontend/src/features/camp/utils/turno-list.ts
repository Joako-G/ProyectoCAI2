import type { CampEnrollment, CampTurno } from '../types/enrollment';
import { TURNO_HOURS, TURNO_LABEL } from './camp-labels';

export function turnoListTitle(turno: CampTurno): string {
  return `Colonia de vacaciones — Turno ${TURNO_LABEL[turno].toLowerCase()} (${TURNO_HOURS[turno]})`;
}

export function enrolledCountLabel(count: number): string {
  return count === 1 ? '1 inscripto' : `${count} inscriptos`;
}

export function childPhones({ fatherPhone, motherPhone, ownPhone }: Pick<CampEnrollment, 'fatherPhone' | 'motherPhone' | 'ownPhone'>): string[] {
  return [['Papá', fatherPhone], ['Mamá', motherPhone], ['Propio', ownPhone]]
    .filter(([, phone]) => phone)
    .map(([owner, phone]) => `${owner}: ${phone}`);
}
