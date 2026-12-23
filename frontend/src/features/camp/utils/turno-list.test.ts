import { describe, expect, it } from 'vitest';
import { childPhones, enrolledCountLabel, turnoListTitle } from './turno-list';

describe('turno list copy', () => {
  it('titles each turno with its hours', () => {
    expect(turnoListTitle('morning')).toBe('Colonia de vacaciones — Turno mañana (8:30 a 12:30)');
    expect(turnoListTitle('afternoon')).toBe('Colonia de vacaciones — Turno tarde (14:00 a 18:00)');
  });

  it('counts the enrolled children', () => {
    expect(enrolledCountLabel(1)).toBe('1 inscripto');
    expect(enrolledCountLabel(12)).toBe('12 inscriptos');
  });

  it('keeps only the phones there are: father, mother, own', () => {
    expect(childPhones({ fatherPhone: '1', motherPhone: '2', ownPhone: '3' })).toEqual(['Papá: 1', 'Mamá: 2', 'Propio: 3']);
    expect(childPhones({ motherPhone: '2' })).toEqual(['Mamá: 2']);
  });
});
