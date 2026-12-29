import type { CampEnrollment, CampTurno } from '../types/enrollment';

// The hours of each turno agreed with the club; the season does not carry them.
const TURNO_TITLE: Record<CampTurno, string> = { morning: 'Turno mañana (8:30 a 12:30)', afternoon: 'Turno tarde (14:00 a 18:00)' };

export function turnoListTitle(turno: CampTurno): string {
  return `Colonia de vacaciones — ${TURNO_TITLE[turno]}`;
}

export function enrolledCountLabel(count: number): string {
  return count === 1 ? '1 inscripto' : `${count} inscriptos`;
}

export function childPhones({ fatherPhone, motherPhone, ownPhone }: Pick<CampEnrollment, 'fatherPhone' | 'motherPhone' | 'ownPhone'>): string[] {
  return [['Papá', fatherPhone], ['Mamá', motherPhone], ['Propio', ownPhone]]
    .filter(([, phone]) => phone)
    .map(([owner, phone]) => `${owner}: ${phone}`);
}
