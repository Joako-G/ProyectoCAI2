import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { renderRentalReceiptPdf, type RentalReceiptDocument } from '../../src/modules/payments/receipt.pdf.js';
import { createRentalReceiptService, monthLabel } from '../../src/modules/rentals/rental.receipt.js';
import { NotFoundError } from '../../src/shared/errors.js';
import { createUsersFile, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { pdfText } from '../payments/pdf-text.js';
import { chargeBody, createTestContext, HEAD } from './helpers.js';

const receipt: RentalReceiptDocument = {
  receiptNumber: 7,
  date: '2026-10-05',
  tenantName: 'Buffet Sol',
  taxId: '20123456789',
  spaceName: 'Salón',
  period: 'noviembre 2026',
  method: 'transfer',
  amount: 50000,
  transferReference: 'Op 98765',
  transferDate: '2026-10-04',
  chargedBy: 'Sofía Vega',
};

describe('monthLabel', () => {
  it('words a month in Spanish', () => {
    expect(monthLabel('2026-11')).toBe('noviembre 2026');
    expect(monthLabel('2027-01')).toBe('enero 2027');
  });
});

describe('renderRentalReceiptPdf', () => {
  it('prints the club header, the receipt number, the tenant, the space, the month, the method and the amount, with no member number', async () => {
    const pdf = await renderRentalReceiptPdf(receipt, { compress: false });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const text = pdfText(pdf);
    for (const expected of ['Club Atlético Independiente', 'Comprobante de alquiler', 'Comprobante N.º 0007', '05/10/2026', 'Buffet Sol', '20123456789', 'Salón', 'noviembre 2026', 'Transferencia', 'Op 98765', '04/10/2026', 'Sofía Vega', '$ 50.000']) {
      expect(text).toContain(expected);
    }
    expect(text).not.toContain('ANULADO');
    expect(text).not.toContain('Socio');
    expect(pdf.toString('latin1')).toContain('/Subtype /Image');
  });

  it('leaves out the tax id, the transfer details and the user line when they are unknown', async () => {
    const { taxId: _taxId, transferReference: _reference, transferDate: _date, chargedBy: _by, ...bare } = receipt;
    const text = pdfText(await renderRentalReceiptPdf({ ...bare, method: 'cash' }, { compress: false }));
    for (const absent of ['CUIT', 'Referencia', 'transferencia', 'Cobrado por']) expect(text).not.toContain(absent);
    expect(text).toContain('Efectivo');
  });

  it('marks an annulled receipt with the reason', async () => {
    const text = pdfText(await renderRentalReceiptPdf({ ...receipt, annulment: { reason: 'Cobro duplicado' } }, { compress: false }));
    expect(text).toContain('ANULADO');
    expect(text).toContain('Motivo: Cobro duplicado');
  });
});

describe('createRentalReceiptService', () => {
  const users = { list: () => [{ id: 'user-1', name: 'Sofía Vega' }] };

  it('renders the stored charge under its numbered filename, with the tax id of the tenant and the user who charged it', async () => {
    const context = await createTestContext();
    try {
      const { space, tenant } = await context.seed();
      const charged = await context.service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }, { period: '2026-11', method: 'transfer', transferReference: 'Op 1', transferDate: '2026-10-04' }), 'user-1');
      const service = createRentalReceiptService({ charges: context.service.charges, tenants: context.service.catalog, users });

      const pdf = await service.render(charged.id, { compress: false });

      expect(pdf.filename).toBe('comprobante-alquiler-0001.pdf');
      expect(pdf.receiptNumber).toBe(1);
      const text = pdfText(pdf.content);
      for (const expected of ['Buffet Sol', '20123456789', 'Salón', 'noviembre 2026', 'Op 1', 'Sofía Vega', '$ 50.000']) expect(text).toContain(expected);
    } finally {
      await context.cleanup();
    }
  });

  it('renders an annulled charge with the mark, and rejects an unknown id', async () => {
    const context = await createTestContext();
    try {
      const { space, tenant } = await context.seed();
      const charged = await context.service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }), 'user-1');
      await context.service.charges.annul(charged.id, 'Error de carga', HEAD);
      const service = createRentalReceiptService({ charges: context.service.charges, tenants: context.service.catalog, users: { list: () => [] } });

      const text = pdfText((await service.render(charged.id, { compress: false })).content);

      expect(text).toContain('ANULADO');
      expect(text).toContain('Motivo: Error de carga');
      expect(text).not.toContain('Cobrado por');
      await expect(service.render('missing')).rejects.toBeInstanceOf(NotFoundError);
    } finally {
      await context.cleanup();
    }
  });
});

describe('GET /api/rentals/charges/:id/receipt.pdf', () => {
  let baseUrl: string;
  let server: Server;
  let id: string;
  const cleanups: Array<() => Promise<void>> = [];

  beforeEach(async () => {
    const users = await createUsersFile();
    const context = await createTestContext();
    cleanups.push(users.cleanup, context.cleanup);
    server = await listenOnFetchSafePort(createApp({ storePath: users.storePath, rentalService: context.service }));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const { space, tenant } = await context.seed();
    id = (await context.service.charges.charge(chargeBody({ tenantId: tenant.id, spaceId: space.id }), 'user-secretary')).id;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    while (cleanups.length > 0) await cleanups.pop()!();
  });

  const get = async (path: string, role?: 'secretary' | 'head_secretary' | 'teacher') =>
    fetch(`${baseUrl}${path}`, { headers: role ? { cookie: await signIn(baseUrl, role) } : {} });

  it('answers 401 without a session and 403 to a teacher', async () => {
    expect((await get(`/api/rentals/charges/${id}/receipt.pdf`)).status).toBe(401);
    expect((await get(`/api/rentals/charges/${id}/receipt.pdf`, 'teacher')).status).toBe(403);
  });

  it('downloads the PDF as an attachment, for both secretary roles', async () => {
    for (const role of ['secretary', 'head_secretary'] as const) {
      const response = await get(`/api/rentals/charges/${id}/receipt.pdf`, role);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/pdf');
      expect(response.headers.get('content-disposition')).toBe('attachment; filename="comprobante-alquiler-0001.pdf"');
      expect(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    }
  });

  it('answers 404 for an unknown id', async () => {
    expect((await get('/api/rentals/charges/missing/receipt.pdf', 'secretary')).status).toBe(404);
  });
});
