import { describe, expect, it } from 'vitest';
import { createCampChargeDeliveryService } from '../../src/modules/camp/camp-charge.delivery.js';
import { ConflictError, NotFoundError } from '../../src/shared/errors.js';
import { chargeBody, createChargeContext, enrollmentBody, medicalBody } from './enrollment.helpers.js';

async function charged(overrides: Record<string, unknown> = {}) {
  const context = await createChargeContext();
  const enrollment = await context.service.create(enrollmentBody(overrides), 'user-1');
  await context.medical.save(enrollment.id, medicalBody(), 'user-1');
  const charge = await context.charges.charge(chargeBody(enrollment.id), 'user-1');
  const delivery = createCampChargeDeliveryService({
    charges: context.charges,
    enrollments: context.service,
    sender: { prepare: ({ number, message }) => ({ link: `${number}|${message}` }) },
  });
  return { ...context, charge, delivery };
}

describe('camp receipt by WhatsApp', () => {
  it('prepares one message for each parent with a phone, never for the child', async () => {
    const { delivery, charge } = await charged({ fatherPhone: '3825550002', ownPhone: '3825550003' });
    const { contacts } = await delivery.forCharge(charge.id);
    expect(contacts.map(({ relation, phone }) => [relation, phone])).toEqual([['mother', '3825550001'], ['father', '3825550002']]);
    expect(contacts[1]!.link).toMatch(/^5493825550002\|/);
  });

  it('says what was paid, with no medical data nor DNI', async () => {
    const { delivery, charge } = await charged();
    const text = (await delivery.forCharge(charge.id)).contacts[0]!.link!;
    for (const expected of ['Club Atlético Independiente', 'Mora Sintética', 'Comprobante N.º 0001', '23/12/2026', 'Quincena', 'Turno mañana', '04/01/2027 al 18/01/2027', '$ 120.000', 'PDF']) {
      expect(text).toContain(expected);
    }
    expect(text).not.toMatch(/Penicilina|0 RH|50111222|Calle Falsa/);
  });

  it('refuses an annulled charge and an unknown one', async () => {
    const { delivery, charges, charge } = await charged();
    await charges.annul(charge.id, 'Error', 'user-1');
    await expect(delivery.forCharge(charge.id)).rejects.toBeInstanceOf(ConflictError);
    await expect(delivery.forCharge('missing')).rejects.toBeInstanceOf(NotFoundError);
  });
});
