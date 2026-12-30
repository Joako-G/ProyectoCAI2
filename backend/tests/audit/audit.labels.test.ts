import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditLabelSources } from '../../src/modules/audit/audit.labels.js';
import type { AuditEntityType } from '../../src/modules/audit/audit.types.js';
import { createTestContext, HEAD_ACTOR } from './helpers.js';

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (cleanups.length > 0) await cleanups.pop()!();
});

// Synthetic records only. The member has a name and a DNI that must never reach a label.
const sources = () => ({
  members: vi.fn(async () => [{ id: 'ea722372-1111-4222-8333-444455556666', memberNumber: '0007', firstName: 'Carla', lastName: 'Prueba', dni: '30111222' }]),
  disciplines: vi.fn(async () => [{ id: 'disc-futbol-1234', name: 'Fútbol' }]),
  users: vi.fn(async () => [{ id: 'user-secretary', name: 'Luis Pérez' }]),
  payments: vi.fn(async () => [{ id: 'pay-0000-1111', receiptNumber: 12 }]),
  cashCounts: vi.fn(async () => [{ id: 'cash-0000-1111', businessDate: '2026-11-01' }]),
  // A trial class has a DNI and a name that must never reach a label.
  trialClasses: vi.fn(async () => [{ id: 'trial-0000-1111', receiptNumber: 12, dni: '30123456', firstName: 'Nora', lastName: 'Díaz' }]),
  // A tenant has a tax id and a contact, and a charge a transfer reference, that must never reach a label.
  rentals: vi.fn(async () => ({
    spaces: [{ id: 'space-0000-1111', name: 'Salón' }],
    tenants: [{ id: 'tenant-0000-1111', name: 'Buffet Sol', taxId: '20123456789', contact: '351 555 0000' }],
    agreements: [{ id: 'agree-0000-1111', tenantId: 'tenant-0000-1111', spaceId: 'space-0000-1111', monthlyAmount: 50000 }],
    charges: [{ id: 'rent-0000-1111', receiptNumber: 12, transferReference: 'Op 98765' }],
  })),
  // An expense description is free text that may name a person, so it must never reach a label.
  expenses: vi.fn(async () => [{ id: 'exp-0000-1111', date: '2026-10-05', category: 'salaries' as const, description: 'Sueldo de Juan Pérez', amount: 50000 }]),
}) satisfies AuditLabelSources;

async function setup(labels?: AuditLabelSources) {
  const context = await createTestContext({ labels });
  cleanups.push(context.cleanup);
  return context;
}

async function labelOf(service: Awaited<ReturnType<typeof setup>>['service'], entityType: AuditEntityType, entityId: string) {
  await service.record({ actorId: HEAD_ACTOR.id, action: 'update', entityType, entityId });
  return (await service.list())[0]!.entityLabel;
}

describe('audit labels', () => {
  it('shows a member by number, a discipline and a user by name, a payment by receipt and a close by date', async () => {
    const { service } = await setup(sources());
    expect(await labelOf(service, 'member', 'ea722372-1111-4222-8333-444455556666')).toBe('Socio 0007');
    expect(await labelOf(service, 'discipline', 'disc-futbol-1234')).toBe('Disciplina Fútbol');
    expect(await labelOf(service, 'user', 'user-secretary')).toBe('Usuario Luis Pérez');
    expect(await labelOf(service, 'payment', 'pay-0000-1111')).toBe('Pago N.º 12');
    expect(await labelOf(service, 'cash_count', 'cash-0000-1111')).toBe('Arqueo del 01/11/2026');
  });

  it('shows a face profile by the member number, never a name or DNI', async () => {
    const { service } = await setup(sources());
    expect(await labelOf(service, 'face_profile', 'ea722372-1111-4222-8333-444455556666')).toBe('Perfil facial del socio 0007');
    expect(await labelOf(service, 'face_profile', 'unknown-member-id-1234')).toBe('Perfil facial unknown-…');
  });

  it('shows a month without activity by the member number, never a name or DNI', async () => {
    const { service } = await setup(sources());
    expect(await labelOf(service, 'activity_pause', 'ea722372-1111-4222-8333-444455556666')).toBe('Sin actividad del socio 0007');
    expect(await labelOf(service, 'member_scholarship', 'ea722372-1111-4222-8333-444455556666')).toBe('Beca del socio 0007');
    expect(await labelOf(service, 'activity_pause', 'unknown-member-id-1234')).toBe('Sin actividad unknown-…');
  });

  it('shows a trial class by its receipt number, never a name or DNI', async () => {
    const { service } = await setup(sources());
    expect(await labelOf(service, 'trial_class', 'trial-0000-1111')).toBe('Clase de prueba N.º 12');
    expect(await labelOf(service, 'trial_class', 'unknown-trial-1234')).toBe('Clase de prueba unknown-…');
  });

  it('names the rental records by what they are, never by a tax id, contact, amount or reference', async () => {
    const { service } = await setup(sources());
    expect(await labelOf(service, 'rental_space', 'space-0000-1111')).toBe('Espacio Salón');
    expect(await labelOf(service, 'rental_tenant', 'tenant-0000-1111')).toBe('Inquilino Buffet Sol');
    expect(await labelOf(service, 'rental_agreement', 'agree-0000-1111')).toBe('Convenio de Buffet Sol en Salón');
    expect(await labelOf(service, 'rental', 'rent-0000-1111')).toBe('Alquiler N.º 12');
    expect(await labelOf(service, 'rental', 'unknown-rent-1234')).toBe('Alquiler unknown-…');
    expect(await labelOf(service, 'rental_tenant', 'unknown-tenant-1234')).toBe('Inquilino unknown-…');
  });

  it('falls back for rental records when no rentals source is given', async () => {
    const { rentals: _omitted, ...without } = sources();
    const { service } = await setup(without);
    expect(await labelOf(service, 'rental', 'rent-0000-1111')).toBe('Alquiler rent-000…');
  });

  it('shows an expense by its category, as the expenses screen names it, and its date, never its description or amount', async () => {
    const { service } = await setup(sources());
    expect(await labelOf(service, 'expense', 'exp-0000-1111')).toBe('Gasto Sueldos del 05/10/2026');
    expect(await labelOf(service, 'expense', 'unknown-exp-1234')).toBe('Gasto unknown-…');
  });

  it('falls back for an expense when no expenses source is given', async () => {
    const { expenses: _omitted, ...without } = sources();
    const { service } = await setup(without);
    expect(await labelOf(service, 'expense', 'exp-0000-1111')).toBe('Gasto exp-0000…');
  });

  it('falls back for a trial class when no trial class source is given', async () => {
    const { trialClasses: _omitted, ...without } = sources();
    const { service } = await setup(without);
    expect(await labelOf(service, 'trial_class', 'trial-0000-1111')).toBe('Clase de prueba trial-00…');
  });

  it('names a tariff by its period and the two singletons by a fixed label, without reading any source', async () => {
    const all = sources();
    const { service } = await setup(all);
    expect(await labelOf(service, 'tariff', '2027-03')).toBe('Tarifa desde 2027-03');
    expect(await labelOf(service, 'surcharge_tiers', 'surcharge_tiers')).toBe('Recargos por pago tardío');
    expect(await labelOf(service, 'proration_rule', 'proration_rule')).toBe('Prorrateo');
    expect(await labelOf(service, 'class_pass_rule', 'class_pass_rule')).toBe('Inscripción por clase');
    expect(await labelOf(service, 'deregistration_threshold', 'deregistration_threshold')).toBe('Baja por falta de pago');
    expect(await labelOf(service, 'camp_season', 'camp_season')).toBe('Temporada de colonia');
    for (const source of Object.values(all)) expect(source).not.toHaveBeenCalled();
  });

  it('names a camp enrollment and its medical record by kind and id only, never by the child', async () => {
    const { service } = await setup(sources());
    expect(await labelOf(service, 'camp_enrollment', 'camp-0000-1111')).toBe('Inscripción de colonia camp-000…');
    expect(await labelOf(service, 'camp_medical_record', 'camp-0000-1111')).toBe('Ficha médica de colonia camp-000…');
  });

  it('names a purge of medical records by its season and count, read from its id', async () => {
    const { service } = await setup(sources());
    expect(await labelOf(service, 'camp_medical_purge', '2026-12-14_12')).toBe('Borrado de fichas médicas de colonia (temporada desde el 14/12/2026): 12 fichas');
    expect(await labelOf(service, 'camp_medical_purge', '2026-12-14_1')).toBe('Borrado de fichas médicas de colonia (temporada desde el 14/12/2026): 1 ficha');
    expect(await labelOf(service, 'camp_medical_purge', 'something-else')).toBe('Borrado de fichas médicas de colonia somethin…');
  });

  it('names a camp charge by its receipt number, never by the child', async () => {
    const { service } = await setup({ ...sources(), campCharges: async () => [{ id: 'charge-1', receiptNumber: 12 }] });
    expect(await labelOf(service, 'camp_charge', 'charge-1')).toBe('Cobro de colonia N.º 12');
  });

  it('names a backup by the day it was made, read from its folder name without any source', async () => {
    const { service } = await setup(sources());
    expect(await labelOf(service, 'backup', 'backup-20261104T150000Z')).toBe('Respaldo del 04/11/2026');
    expect(await labelOf(service, 'backup', 'something-else')).toBe('Respaldo somethin…');
  });

  it('reads each source once per request, however many entries there are, and skips sources it does not need', async () => {
    const all = sources();
    const { service } = await setup(all);
    for (const entityId of ['a', 'b', 'c']) await service.record({ actorId: HEAD_ACTOR.id, action: 'update', entityType: 'member', entityId });
    await service.record({ actorId: HEAD_ACTOR.id, action: 'update', entityType: 'discipline', entityId: 'x' });
    await service.list();
    expect(all.members).toHaveBeenCalledTimes(1);
    expect(all.disciplines).toHaveBeenCalledTimes(1);
    expect(all.users).not.toHaveBeenCalled();
    expect(all.payments).not.toHaveBeenCalled();
    expect(all.cashCounts).not.toHaveBeenCalled();
    expect(all.trialClasses).not.toHaveBeenCalled();
    expect(all.rentals).not.toHaveBeenCalled();
  });

  it('falls back to a short readable form for a record that no longer resolves, and never fails the list', async () => {
    const { service } = await setup(sources());
    expect(await labelOf(service, 'member', 'ffffffff-9999-4888-8777-666655554444')).toBe('Socio ffffffff…');
    expect(await labelOf(service, 'payment', 'p1')).toBe('Pago p1');
    expect(await labelOf(service, 'cash_count', 'c1')).toBe('Arqueo c1');
  });

  it('falls back when a source fails, logs only a short message, and still lists everything', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = { ...sources(), members: vi.fn(async () => { throw new Error('members file is corrupt: /secret/path'); }) };
    const { service } = await setup(broken);
    await service.record({ actorId: HEAD_ACTOR.id, action: 'update', entityType: 'discipline', entityId: 'disc-futbol-1234' });
    await service.record({ actorId: HEAD_ACTOR.id, action: 'update', entityType: 'member', entityId: 'ea722372-1111-4222-8333-444455556666' });
    expect((await service.list()).map((entry) => entry.entityLabel)).toEqual(['Socio ea722372…', 'Disciplina Fútbol']);
    expect(String(error.mock.calls[0]![0])).not.toContain('/secret/path');
  });

  it('falls back to the short form for everything when no sources are given', async () => {
    const { service } = await setup();
    expect(await labelOf(service, 'member', 'm1')).toBe('Socio m1');
  });

  it('adds the label at read time only: the stored entry keeps the id and holds no label or personal data', async () => {
    const { service, storedText } = await setup(sources());
    await service.record({ actorId: HEAD_ACTOR.id, action: 'update', entityType: 'member', entityId: 'ea722372-1111-4222-8333-444455556666', changedFields: ['category'] });
    expect((await service.list())[0]!.entityLabel).toBe('Socio 0007');
    const stored = await storedText();
    expect(JSON.parse(stored)[0]).not.toHaveProperty('entity_label');
    for (const forbidden of ['0007', 'Carla', 'Prueba', '30111222']) expect(stored).not.toContain(forbidden);
    expect(stored).toContain('ea722372-1111-4222-8333-444455556666');
  });
});
