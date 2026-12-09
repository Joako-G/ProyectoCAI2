import { describe, expect, it } from 'vitest';
import { accessHeadline, describeRecognizeError } from './access-format';
import { ApiError } from '../../members/services/members-api';

describe('debtor headline', () => {
  const debtor = (unpaidPeriodCount: number, dueMonthCount?: number) => ({
    result: 'yellow' as const,
    reason: 'debtor' as const,
    member: { memberNumber: '0003', name: 'Rocío Ferreyra', unpaidPeriodCount, ...(dueMonthCount === undefined ? {} : { dueMonthCount }) },
  });

  it('counts only the due fees, not the month that has not fallen due yet', () => {
    expect(accessHeadline(debtor(2, 1))).toBe('Puede ingresar — tiene 1 cuota vencida');
    expect(accessHeadline(debtor(3, 2))).toBe('Puede ingresar — tiene 2 cuotas vencidas');
  });

  it('falls back to every owed month when the server sends no due count', () => {
    expect(accessHeadline(debtor(2))).toBe('Puede ingresar — tiene 2 cuotas vencidas');
  });
});

describe('face recognition copy', () => {
  it('says a face nobody matched is not recognized and asks for the DNI', () => {
    expect(accessHeadline({ result: 'red', reason: 'not_recognized' })).toBe('No reconocido — ingrese el DNI');
  });

  it('says the recognition is unavailable on a 503 and points to the DNI', () => {
    expect(describeRecognizeError(new ApiError(503, 'faces_unavailable', 'x'))).toBe('Reconocimiento facial no disponible — use el DNI');
  });

  it('keeps other failures short and points to the DNI', () => {
    expect(describeRecognizeError(new ApiError(500, 'x', 'x'))).toBe('No se pudo reconocer la cara. Use el DNI.');
    expect(describeRecognizeError(new ApiError(403, 'forbidden', 'x'))).toBe('No tiene permiso para usar el reconocimiento facial.');
  });
});
