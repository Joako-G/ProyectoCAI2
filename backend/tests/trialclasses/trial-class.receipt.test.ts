import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { renderTrialClassReceiptPdf, type TrialClassReceiptDocument } from '../../src/modules/payments/receipt.pdf.js';
import { createTrialClassReceiptService } from '../../src/modules/trialclasses/trial-class.receipt.js';
import { NotFoundError } from '../../src/shared/errors.js';
import { createUsersFile, signIn } from '../authorization/helpers.js';
import { listenOnFetchSafePort } from '../helpers/listen.mjs';
import { pdfText } from '../payments/pdf-text.js';
import { createTestContext, validBody } from './helpers.js';

const receipt: TrialClassReceiptDocument = {
  receiptNumber: 7,
  date: '2026-10-05',
  personName: 'Nora Díaz',
  dni: '30123456',
  disciplineName: 'Básquet',
  teacherName: 'Marcos Ledesma',
  method: 'qr',
  amount: 3000,
  chargedBy: 'Sofía Vega',
};

describe('renderTrialClassReceiptPdf', () => {
  it('prints the club header, the receipt number, the person, the teacher and the amount, with no member number', async () => {
    const pdf = await renderTrialClassReceiptPdf(receipt, { compress: false });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const text = pdfText(pdf);
    for (const expected of ['Club Atlético Independiente', 'Clase de prueba', 'Comprobante N.º 0007', '05/10/2026', 'Nora Díaz', '30123456', 'Básquet', 'Marcos Ledesma', 'QR', 'Sofía Vega', '$ 3.000']) {
      expect(text).toContain(expected);
    }
    expect(text).not.toContain('ANULADO');
    expect(text).not.toContain('Socio');
    expect(pdf.toString('latin1')).toContain('/Subtype /Image');
  });

  it('marks an annulled receipt with the reason', async () => {
    const text = pdfText(await renderTrialClassReceiptPdf({ ...receipt, annulment: { reason: 'Cobro duplicado' } }, { compress: false }));
    expect(text).toContain('ANULADO');
    expect(text).toContain('Motivo: Cobro duplicado');
  });

  it('leaves out the secretary line when the user is unknown', async () => {
    const { chargedBy: _chargedBy, ...anonymous } = receipt;
    expect(pdfText(await renderTrialClassReceiptPdf(anonymous, { compress: false }))).not.toContain('Cobrado por');
  });
});

describe('createTrialClassReceiptService', () => {
  it('renders the stored trial class under its numbered filename, with the name of the user who charged it', async () => {
    const context = await createTestContext();
    try {
      const charged = await context.service.charge(validBody, 'user-1');
      const service = createTrialClassReceiptService({ trialClasses: context.service, users: { list: () => [{ id: 'user-1', name: 'Sofía Vega' }] } });
      const pdf = await service.render(charged.id, { compress: false });
      expect(pdf.filename).toBe('comprobante-clase-de-prueba-0001.pdf');
      const text = pdfText(pdf.content);
      expect(text).toContain('Nora Díaz');
      expect(text).toContain('Sofía Vega');
      expect(text).toContain('Marcos Ledesma');
    } finally {
      await context.cleanup();
    }
  });

  it('renders an annulled trial class with the mark, and rejects an unknown id', async () => {
    const context = await createTestContext();
    try {
      const charged = await context.service.charge(validBody, 'user-1');
      await context.service.annul(charged.id, 'Error de carga', 'user-1');
      const service = createTrialClassReceiptService({ trialClasses: context.service, users: { list: () => [] } });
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

describe('GET /api/payments/trial-classes/:id/receipt.pdf', () => {
  let baseUrl: string;
  let server: Server;
  let id: string;
  const cleanups: Array<() => Promise<void>> = [];

  beforeEach(async () => {
    const users = await createUsersFile();
    const context = await createTestContext();
    cleanups.push(users.cleanup, context.cleanup);
    server = await listenOnFetchSafePort(createApp({ storePath: users.storePath, trialClassService: context.service, paymentService: context.payments.service }));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    id = (await context.service.charge(validBody, 'user-secretary')).id;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    while (cleanups.length > 0) await cleanups.pop()!();
  });

  const get = async (path: string, role?: 'secretary' | 'head_secretary' | 'teacher') =>
    fetch(`${baseUrl}${path}`, { headers: role ? { cookie: await signIn(baseUrl, role) } : {} });

  it('answers 401 without a session and 403 to a teacher', async () => {
    expect((await get(`/api/payments/trial-classes/${id}/receipt.pdf`)).status).toBe(401);
    expect((await get(`/api/payments/trial-classes/${id}/receipt.pdf`, 'teacher')).status).toBe(403);
  });

  it('downloads the PDF as an attachment, naming the secretary from the users file', async () => {
    for (const role of ['secretary', 'head_secretary'] as const) {
      const response = await get(`/api/payments/trial-classes/${id}/receipt.pdf`, role);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/pdf');
      expect(response.headers.get('content-disposition')).toBe('attachment; filename="comprobante-clase-de-prueba-0001.pdf"');
      const body = Buffer.from(await response.arrayBuffer());
      expect(body.subarray(0, 5).toString()).toBe('%PDF-');
    }
  });

  it('answers 404 for an unknown id', async () => {
    expect((await get('/api/payments/trial-classes/missing/receipt.pdf', 'secretary')).status).toBe(404);
  });
});
