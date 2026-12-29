import { describe, expect, it } from 'vitest';
import { ApiError } from '../../members/services/members-api';
import { actionLabel, changedFieldsLabel, describeLoadError, entityTypeLabel, formatInstant } from './audit-format';
import { memberNumberOf } from './audit-filters';

describe('audit-format', () => {
  it('writes the instant in the club time zone as day/month/year and 24-hour time', () => {
    // 15:30 UTC is 12:30 in Tucumán (UTC-3).
    expect(formatInstant('2026-11-01T15:30:00.000Z')).toBe('01/11/2026 12:30');
    // 01:15 UTC is still the previous club day.
    expect(formatInstant('2026-11-01T01:15:00.000Z')).toBe('31/10/2026 22:15');
  });

  it('names every action the server can record in Spanish', () => {
    expect(['create', 'update', 'deactivate', 'reactivate', 'delete', 'annul', 'close'].map(actionLabel)).toEqual([
      'Alta', 'Modificación', 'Baja', 'Reactivación', 'Eliminación', 'Anulación', 'Cierre',
    ]);
  });

  it('names a month without activity in the filter and takes the member number from its label', () => {
    expect(entityTypeLabel('activity_pause')).toBe('Meses sin actividad');
    expect(memberNumberOf({ entityType: 'activity_pause', entityLabel: 'Sin actividad del socio 0007' })).toBe('0007');
    expect(memberNumberOf({ entityType: 'activity_pause', entityLabel: 'Sin actividad ea722372…' })).toBeUndefined();
  });

  it('names a trial class in the filter, and takes no member number from its label', () => {
    expect(entityTypeLabel('trial_class')).toBe('Clases de prueba');
    expect(memberNumberOf({ entityType: 'trial_class', entityLabel: 'Clase de prueba N.º 12' })).toBeUndefined();
  });

  it('names the rental records in the filter, and takes no member number from their labels', () => {
    expect(entityTypeLabel('rental')).toBe('Alquileres');
    expect(entityTypeLabel('rental_space')).toBe('Espacios de alquiler');
    expect(entityTypeLabel('rental_tenant')).toBe('Inquilinos');
    expect(entityTypeLabel('rental_agreement')).toBe('Convenios de alquiler');
    expect(memberNumberOf({ entityType: 'rental', entityLabel: 'Alquiler N.º 12' })).toBeUndefined();
    expect(changedFieldsLabel(['contact', 'taxId', 'monthlyAmount'])).toBe('Contacto, CUIT o DNI, Importe mensual');
  });

  it('names a camp charge in the filter, and takes no member number from its label', () => {
    expect(entityTypeLabel('camp_charge')).toBe('Cobros de colonia');
    expect(memberNumberOf({ entityType: 'camp_charge', entityLabel: 'Cobro de colonia N.º 12' })).toBeUndefined();
  });

  it('names the camp enrollment and medical records and their changed fields', () => {
    expect(entityTypeLabel('camp_enrollment')).toBe('Inscripciones de colonia');
    expect(entityTypeLabel('camp_medical_record')).toBe('Fichas médicas de colonia');
    expect(changedFieldsLabel(['address', 'ownPhone', 'fatherPhone', 'motherPhone', 'turno', 'modality', 'startsOn', 'endsOn', 'pickupPersons', 'memberId']))
      .toBe('Domicilio, Teléfono propio, Teléfono del padre, Teléfono de la madre, Turno, Modalidad, Fecha de inicio, Fecha de finalización, Personas autorizadas a retirar, Socio vinculado');
    expect(changedFieldsLabel(['bloodType', 'allergic', 'allergyDetail', 'asthmatic', 'epileptic', 'heartCondition', 'heartConditionDetail']))
      .toBe('Grupo y factor sanguíneo, Alergia, Detalle de la alergia, Asma, Epilepsia, Afección cardíaca, Detalle de la afección cardíaca');
    expect(changedFieldsLabel(['jointBoneCondition', 'jointBoneConditionDetail', 'eatingDisorder', 'eatingDisorderDetail', 'healthRecommendations', 'takesMedication', 'medicationDetail', 'signedBy']))
      .toBe('Afección articular u ósea, Detalle de la afección articular u ósea, Trastorno alimentario, Detalle del trastorno alimentario, Recomendaciones de salud, Toma medicación, Detalle de la medicación, Firmante');
  });

  it('names a purge of camp medical records', () => {
    expect(entityTypeLabel('camp_medical_purge')).toBe('Borrado de fichas médicas de colonia');
  });

  it('lists changed fields with friendly names, keeps unknown ones as they are and shows a dash for none', () => {
    expect(changedFieldsLabel(['category', 'whatsapp'])).toBe('Categoría, WhatsApp');
    expect(changedFieldsLabel(['password'])).toBe('Contraseña');
    expect(changedFieldsLabel(['somethingNew'])).toBe('somethingNew');
    expect(changedFieldsLabel([])).toBe('—');
  });

  it('explains a failed read in Spanish and never shows the server message', () => {
    expect(describeLoadError(new ApiError(403, 'forbidden', 'Forbidden'))).toBe('No tiene permiso para ver la auditoría.');
    expect(describeLoadError(new ApiError(500, 'internal_error', 'boom'))).toBe('Intente de nuevo.');
    expect(describeLoadError(new ApiError(500, 'audit_unreadable', 'The audit log could not be read'))).toBe(
      'El registro de auditoría está dañado o no se puede leer. Avise a quien mantiene el sistema.',
    );
    expect(describeLoadError(new TypeError('network'))).toBe('No se pudo conectar con el servidor.');
  });
});
