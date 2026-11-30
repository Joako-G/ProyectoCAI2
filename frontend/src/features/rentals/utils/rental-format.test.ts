import { describe, expect, it } from 'vitest';
import { ApiError } from '../../members/services/members-api';
import { buildAgreement } from '../test/fixtures';
import { agreementFor, chargePeriods, currentPeriod, describeRentalError, formatTaxId, parseAmount, todayIso } from './rental-format';

const conflict = (message: string) => new ApiError(409, 'conflict', message);

describe('chargePeriods', () => {
  it('lists from 12 months back to 3 ahead of the current month, oldest first', () => {
    const periods = chargePeriods(new Date(2026, 10, 30));
    expect(periods).toHaveLength(16);
    expect(periods[0]).toBe('2025-11');
    expect(periods[12]).toBe('2026-11');
    expect(periods[15]).toBe('2027-02');
  });

  it('names the current month and today with the local calendar', () => {
    expect(currentPeriod(new Date(2026, 0, 5))).toBe('2026-01');
    expect(todayIso(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });
});

describe('agreementFor', () => {
  it('finds the active agreement of the tenant and the space, and ignores inactive ones', () => {
    const active = buildAgreement({ id: 'a-2', monthlyAmount: 90000 });
    const agreements = [buildAgreement({ id: 'a-1', active: false }), active, buildAgreement({ id: 'a-3', spaceId: 'space-2' })];
    expect(agreementFor(agreements, 'tenant-1', 'space-1')).toBe(active);
    expect(agreementFor(agreements, 'tenant-1', 'space-9')).toBeUndefined();
    expect(agreementFor(agreements, '', 'space-1')).toBeUndefined();
  });
});

describe('parseAmount', () => {
  it('reads whole pesos only', () => {
    expect(parseAmount('80000')).toBe(80000);
    expect(parseAmount('')).toBeUndefined();
    expect(parseAmount('0')).toBeUndefined();
    expect(parseAmount('1500,50')).toBeUndefined();
    expect(parseAmount('1.500')).toBeUndefined();
  });
});

describe('describeRentalError', () => {
  it.each([
    ['This month was already charged for this tenant and space', 'Ese mes ya está cobrado para este inquilino y espacio.'],
    ['The tenant is inactive', 'El inquilino está inactivo.'],
    ['The space is inactive', 'El espacio está inactivo.'],
    ['Tenant is inactive', 'El inquilino está inactivo.'],
    ['Space is inactive', 'El espacio está inactivo.'],
    ['A space with this name already exists', 'Ya existe un espacio con ese nombre.'],
    ['This tenant already has an active agreement for this space', 'Este inquilino ya tiene un convenio activo para este espacio.'],
    ['Tenant is already inactive', 'El registro ya estaba inactivo. Actualice la pantalla.'],
    ['Space is already active', 'El registro ya estaba activo. Actualice la pantalla.'],
    ['Request id was already used for a different rental charge', 'Este cobro ya se registró con otros datos. Revise el historial y vuelva a cargarlo.'],
    ['Rental charge is already annulled', 'El alquiler ya estaba anulado.'],
  ])('words the conflict "%s" in Spanish', (message, expected) => {
    expect(describeRentalError(conflict(message)).message).toBe(expected);
  });

  it('turns the fields of a 400 into Spanish messages, one per field', () => {
    const error = new ApiError(400, 'validation_error', 'x', {
      tenantId: 'Required',
      period: 'Must be between 12 months back',
      amount: 'Required: the tenant has no active agreement for this space',
      transferDate: 'The transfer date cannot be in the future',
      taxId: 'Must be a DNI (7 or 8 digits) or a CUIT (11 digits)',
      monthlyAmount: 'Must be a whole number of pesos',
      unknownField: 'whatever',
    });
    expect(describeRentalError(error)).toEqual({
      message: 'Revise los datos ingresados.',
      fieldErrors: {
        tenantId: 'Elija el inquilino.',
        period: 'Elija un mes dentro del rango permitido.',
        amount: 'Ingrese el importe en pesos: este inquilino no tiene un convenio activo para este espacio.',
        transferDate: 'La fecha de la transferencia no puede ser futura.',
        taxId: 'Ingrese un DNI (7 u 8 dígitos) o un CUIT (11 dígitos).',
        monthlyAmount: 'Ingrese un importe entero de pesos.',
      },
    });
  });

  it('words a refused permission, a missing record, a network failure and anything else', () => {
    expect(describeRentalError(new ApiError(403, 'forbidden', 'x')).message).toBe('No tiene permiso para realizar esta operación.');
    expect(describeRentalError(new ApiError(404, 'not_found', 'x')).message).toBe('No se encontró el registro. Actualice la pantalla.');
    expect(describeRentalError(new TypeError('Failed to fetch')).message).toBe('No se pudo conectar con el servidor.');
    expect(describeRentalError(new ApiError(500, 'x', 'x')).message).toBe('No se pudo completar la operación. Intente de nuevo.');
  });
});

describe('formatTaxId', () => {
  it('groups an 11-digit CUIT/CUIL as XX-XXXXXXXX-X', () => {
    expect(formatTaxId('20111111112')).toBe('20-11111111-2');
  });

  it('leaves a DNI and anything else as typed', () => {
    expect(formatTaxId('30123456')).toBe('30123456');
    expect(formatTaxId('20-11111111-2')).toBe('20-11111111-2');
    expect(formatTaxId('abc')).toBe('abc');
  });
});
