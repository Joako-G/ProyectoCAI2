import { describe, expect, it } from 'vitest';
import { buildDiscipline } from '../../disciplines/test/fixtures';
import { ApiError } from '../../members/services/members-api';
import { chargeableDisciplines, describeTrialClassError, DNI_FILTER_MESSAGE } from './trial-class-format';

const conflict = (message: string) => new ApiError(409, 'conflict', message);

describe('chargeableDisciplines', () => {
  it('keeps only the active disciplines that have a trial class price', () => {
    const priced = buildDiscipline({ id: 'a', trialClassPrice: 3000 });
    const kept = chargeableDisciplines([
      priced,
      buildDiscipline({ id: 'b' }),
      buildDiscipline({ id: 'c', trialClassPrice: 3000, status: 'inactive' }),
    ]);
    expect(kept).toEqual([priced]);
  });
});

describe('describeTrialClassError', () => {
  it('says how many trial classes the person already took', () => {
    expect(describeTrialClassError(conflict('Trial class limit reached: 2 per person in this discipline')).message)
      .toBe('Esta persona ya tomó 2 clases de prueba de esta disciplina.');
    expect(describeTrialClassError(conflict('Trial class limit reached: 1 per person in this discipline')).message)
      .toBe('Esta persona ya tomó 1 clase de prueba de esta disciplina.');
  });

  it.each([
    ['The discipline has no trial class price', 'Esta disciplina no tiene precio de clase de prueba. Avise a la jefatura de secretaría.'],
    ['The discipline is inactive', 'Esta disciplina está inactiva: no admite clases de prueba.'],
    ['Request id was already used for a different trial class', 'Este cobro ya se registró con otros datos. Revise el historial y vuelva a cargarlo.'],
    ['Trial class is already annulled', 'La clase de prueba ya estaba anulada.'],
  ])('words the conflict "%s" in Spanish', (message, expected) => {
    expect(describeTrialClassError(conflict(message)).message).toBe(expected);
  });

  it('turns the fields of a 400 into Spanish messages, one per field', () => {
    const error = new ApiError(400, 'validation_error', 'x', { dni: 'DNI must have 7 or 8 digits', firstName: 'First name is required', lastName: 'Last name is required', disciplineId: 'Required', method: 'Must be one of', requestId: 'Required' });
    expect(describeTrialClassError(error)).toEqual({
      message: 'Revise los datos ingresados.',
      fieldErrors: {
        dni: 'Ingrese un DNI de 7 u 8 dígitos.',
        firstName: 'Ingrese el nombre.',
        lastName: 'Ingrese el apellido.',
        disciplineId: 'Elija una disciplina.',
        method: 'Elija el medio de pago.',
      },
    });
  });

  it('words a refused permission, a missing record, a network failure and anything else', () => {
    expect(describeTrialClassError(new ApiError(403, 'forbidden', 'x')).message).toBe('No tiene permiso para realizar esta operación.');
    expect(describeTrialClassError(new ApiError(404, 'not_found', 'x')).message).toBe('No se encontró la clase de prueba. Actualice la pantalla.');
    expect(describeTrialClassError(new TypeError('Failed to fetch')).message).toBe('No se pudo conectar con el servidor.');
    expect(describeTrialClassError(new ApiError(500, 'x', 'x')).message).toBe('No se pudo completar la operación. Intente de nuevo.');
  });

  it('exposes the message for a DNI filter that cannot match', () => {
    expect(DNI_FILTER_MESSAGE).toBe('Ingrese un DNI de 7 u 8 dígitos.');
  });
});
