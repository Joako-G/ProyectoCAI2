import { describe, expect, it } from 'vitest';
import { createCampChargeReceiptService } from '../../src/modules/camp/camp-charge.receipt.js';
import { NotFoundError } from '../../src/shared/errors.js';
import { pdfText } from '../payments/pdf-text.js';
import { chargeBody, createChargeContext, enrollmentBody, medicalBody } from './enrollment.helpers.js';

async function receiptOf(overrides: Record<string, unknown> = {}, charge: Record<string, unknown> = {}) {
  const context = await createChargeContext([{ id: 'member-1', dni: '50111222', status: 'active' }]);
  const enrollment = await context.service.create(enrollmentBody(overrides), 'user-1');
  await context.medical.save(enrollment.id, medicalBody(), 'user-1');
  const stored = await context.charges.charge(chargeBody(enrollment.id, charge), 'user-1');
  const service = createCampChargeReceiptService({ charges: context.charges, users: { list: () => [{ id: 'user-1', name: 'Sofía Vega' }] } });
  return { ...context, stored, service };
}

describe('camp charge receipt', () => {
  it('prints the child, the period, the price, the discount and the total, and no medical or family data', async () => {
    const { service, stored } = await receiptOf({}, { discount: 'member' });
    const pdf = await service.render(stored.id, { compress: false });
    expect(pdf.filename).toBe('comprobante-colonia-0001.pdf');
    const text = pdfText(pdf.content);
    for (const expected of ['Comprobante de colonia de vacaciones', 'Comprobante N.º 0001', '23/12/2026', 'Mora Sintética', '50111222', 'Quincena', 'Mañana', '04/01/2027 al 18/01/2027', 'Transferencia', 'Sofía Vega', '$ 120.000', 'Descuento: Socio', '- $ 20.000', '$ 100.000']) {
      expect(text).toContain(expected);
    }
    for (const forbidden of ['Penicilina', 'protector solar', '0 RH+', 'Tutora Inventada', 'Calle Falsa', '3825550001', 'ANULADO']) {
      expect(text).not.toContain(forbidden);
    }
  });

  it.each([
    ['agreement', 'transfer', 'Descuento: Convenio Colegio de Arquitectos'],
    ['cash', 'cash', 'Descuento: Pago en efectivo'],
  ])('words the %s discount', async (discount, method, label) => {
    const { service, stored } = await receiptOf({ modality: 'month', turno: 'afternoon' }, { discount, method });
    const text = pdfText((await service.render(stored.id, { compress: false })).content);
    for (const expected of [label, 'Mes completo', 'Tarde']) expect(text).toContain(expected);
  });

  it('has no discount line without a discount, marks an annulled one and refuses an unknown id', async () => {
    const { service, charges, stored } = await receiptOf();
    await charges.annul(stored.id, 'Error de carga', 'user-1');
    const text = pdfText((await service.render(stored.id, { compress: false })).content);
    expect(text).not.toContain('Descuento');
    expect(text).toContain('ANULADO');
    expect(text).toContain('Motivo: Error de carga');
    await expect(service.render('missing')).rejects.toBeInstanceOf(NotFoundError);
  });
});
