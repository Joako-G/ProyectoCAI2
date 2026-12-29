import { readFileSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import { RECEIPT_CREST_FILE } from '../../config/paths.js';
import { CLUB_NAME } from '../../shared/club.js';
import { formatClubDate, formatPesos, formatReceiptNumber } from './receipt.format.js';
import type { PaymentMethod } from './payment.types.js';


export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  debit: 'Débito',
  qr: 'QR',
  transfer: 'Transferencia',
};

/** Everything the PDF prints; the caller words the lines in Spanish. */
export interface ReceiptDocument {
  receiptNumber: number;
  /** Club-local date, `YYYY-MM-DD`. */
  paymentDate: string;
  memberName: string;
  memberNumber: string;
  method: PaymentMethod;
  lines: ReadonlyArray<{ label: string; amount: number }>;
  total: number;
  annulment?: { reason: string };
}

export interface RenderOptions {
  /** Test hook: set to false to leave the page streams uncompressed so the text can be read back. */
  compress?: boolean;
}

const MARGIN = 56;
const INK = '#1a1a1a';
const MUTED = '#5f6368';
const RULE = '#c9ccd1';
const ALERT = '#b3261e';

let crest: Buffer | undefined;
/** The crest bytes, or undefined when the asset is missing. */
export function loadCrest(): Buffer | undefined {
  try {
    crest ??= readFileSync(RECEIPT_CREST_FILE);
    return crest;
  } catch {
    // A missing asset must not stop a receipt from being produced.
    return undefined;
  }
}

/** What every receipt layout prints; the two public renderers only differ in these values. */
interface ReceiptLayout {
  /** Under the club name, e.g. "Comprobante de pago". */
  kind: string;
  receiptNumber: number;
  meta: ReadonlyArray<[string, string]>;
  lines: ReadonlyArray<{ label: string; amount: number }>;
  total: number;
  annulment?: { reason: string };
}

/** Renders one receipt as a single-page A4 PDF. Pure apart from reading the crest asset. */
export function renderReceiptPdf(receipt: ReceiptDocument, options: RenderOptions = {}): Promise<Buffer> {
  return renderLayout(
    {
      kind: 'Comprobante de pago',
      receiptNumber: receipt.receiptNumber,
      meta: [
        ['Fecha', formatClubDate(receipt.paymentDate)],
        ['Socio', `${receipt.memberName} · N.º ${receipt.memberNumber}`],
        ['Medio de pago', METHOD_LABEL[receipt.method] ?? receipt.method],
      ],
      lines: receipt.lines,
      total: receipt.total,
      ...(receipt.annulment ? { annulment: receipt.annulment } : {}),
    },
    options,
  );
}

/** Everything the trial class receipt prints. The person is not a member, so there is no member number. */
export interface TrialClassReceiptDocument {
  receiptNumber: number;
  /** Club-local date, `YYYY-MM-DD`. */
  date: string;
  personName: string;
  dni: string;
  disciplineName: string;
  teacherName: string;
  method: PaymentMethod;
  amount: number;
  /** Name of the user who charged it; the line is left out when unknown. */
  chargedBy?: string;
  annulment?: { reason: string };
}

/** Renders the receipt of a trial class with the same layout as a payment receipt. */
export function renderTrialClassReceiptPdf(receipt: TrialClassReceiptDocument, options: RenderOptions = {}): Promise<Buffer> {
  return renderLayout(
    {
      kind: 'Comprobante de clase de prueba',
      receiptNumber: receipt.receiptNumber,
      meta: [
        ['Fecha', formatClubDate(receipt.date)],
        ['Persona', receipt.personName],
        ['DNI', receipt.dni],
        ['Medio de pago', METHOD_LABEL[receipt.method] ?? receipt.method],
        ...(receipt.chargedBy ? [['Cobrado por', receipt.chargedBy] as [string, string]] : []),
      ],
      lines: [{ label: `Clase de prueba · ${receipt.disciplineName} · Profesor: ${receipt.teacherName}`, amount: receipt.amount }],
      total: receipt.amount,
      ...(receipt.annulment ? { annulment: receipt.annulment } : {}),
    },
    options,
  );
}

/** Everything the rental receipt prints. The tenant is not a member, so there is no member number. */
export interface RentalReceiptDocument {
  receiptNumber: number;
  /** Club-local date the charge was recorded, `YYYY-MM-DD`. */
  date: string;
  tenantName: string;
  /** CUIT or DNI, digits; the line is left out when unknown. */
  taxId?: string;
  spaceName: string;
  /** The rented month in words, e.g. "noviembre 2026". */
  period: string;
  method: PaymentMethod;
  amount: number;
  transferReference?: string;
  /** `YYYY-MM-DD`. */
  transferDate?: string;
  /** Name of the user who charged it; the line is left out when unknown. */
  chargedBy?: string;
  annulment?: { reason: string };
}

/** Renders the receipt of a rental with the same layout as a payment receipt. */
export function renderRentalReceiptPdf(receipt: RentalReceiptDocument, options: RenderOptions = {}): Promise<Buffer> {
  return renderLayout(
    {
      kind: 'Comprobante de alquiler',
      receiptNumber: receipt.receiptNumber,
      meta: [
        ['Fecha', formatClubDate(receipt.date)],
        ['Inquilino', receipt.tenantName],
        ...(receipt.taxId ? [['CUIT / DNI', receipt.taxId] as [string, string]] : []),
        ['Espacio', receipt.spaceName],
        ['Mes', receipt.period],
        ['Medio de pago', METHOD_LABEL[receipt.method] ?? receipt.method],
        ...(receipt.transferReference ? [['Referencia', receipt.transferReference] as [string, string]] : []),
        ...(receipt.transferDate ? [['Fecha de transf.', formatClubDate(receipt.transferDate)] as [string, string]] : []),
        ...(receipt.chargedBy ? [['Cobrado por', receipt.chargedBy] as [string, string]] : []),
      ],
      lines: [{ label: `Alquiler · ${receipt.spaceName} · ${receipt.period}`, amount: receipt.amount }],
      total: receipt.amount,
      ...(receipt.annulment ? { annulment: receipt.annulment } : {}),
    },
    options,
  );
}

/** Everything the summer camp receipt prints. No medical or family data belongs here. */
export interface CampReceiptDocument {
  receiptNumber: number;
  /** Club-local date, `YYYY-MM-DD`. */
  date: string;
  childName: string;
  dni: string;
  modality: 'week' | 'fortnight' | 'month';
  turno: 'morning' | 'afternoon';
  /** `YYYY-MM-DD`, both days included. */
  startsOn: string;
  endsOn: string;
  listPrice: number;
  discount: 'none' | 'member' | 'agreement' | 'cash';
  discountAmount: number;
  amount: number;
  method: PaymentMethod;
  /** Name of the user who charged it; the line is left out when unknown. */
  chargedBy?: string;
  annulment?: { reason: string };
}

const CAMP_MODALITY_LABEL = { week: 'Semana', fortnight: 'Quincena', month: 'Mes completo' } as const;
const CAMP_TURNO_LABEL = { morning: 'Mañana', afternoon: 'Tarde' } as const;
const CAMP_DISCOUNT_LABEL = { member: 'Socio', agreement: 'Convenio Colegio de Arquitectos', cash: 'Pago en efectivo' } as const;

/** Renders the receipt of a summer camp charge with the same layout as a payment receipt. */
export function renderCampReceiptPdf(receipt: CampReceiptDocument, options: RenderOptions = {}): Promise<Buffer> {
  const modality = CAMP_MODALITY_LABEL[receipt.modality];
  return renderLayout(
    {
      kind: 'Comprobante de colonia de vacaciones',
      receiptNumber: receipt.receiptNumber,
      meta: [
        ['Fecha', formatClubDate(receipt.date)],
        ['Nombre', receipt.childName],
        ['DNI', receipt.dni],
        ['Modalidad', modality],
        ['Turno', CAMP_TURNO_LABEL[receipt.turno]],
        ['Período', `${formatClubDate(receipt.startsOn)} al ${formatClubDate(receipt.endsOn)}`],
        ['Medio de pago', METHOD_LABEL[receipt.method] ?? receipt.method],
        ...(receipt.chargedBy ? [['Cobrado por', receipt.chargedBy] as [string, string]] : []),
      ],
      lines: [
        { label: `Colonia de vacaciones · ${modality}`, amount: receipt.listPrice },
        ...(receipt.discount === 'none' ? [] : [{ label: `Descuento: ${CAMP_DISCOUNT_LABEL[receipt.discount]}`, amount: -receipt.discountAmount }]),
      ],
      total: receipt.amount,
      ...(receipt.annulment ? { annulment: receipt.annulment } : {}),
    },
    options,
  );
}

function renderLayout(receipt: ReceiptLayout, { compress = true }: RenderOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const number = formatReceiptNumber(receipt.receiptNumber);
    const document = new PDFDocument({
      size: 'A4',
      margin: MARGIN,
      compress,
      info: { Title: `Comprobante N.º ${number}`, Author: CLUB_NAME },
    });
    const chunks: Buffer[] = [];
    document.on('data', (chunk: Buffer) => chunks.push(chunk));
    document.on('end', () => resolve(Buffer.concat(chunks)));
    document.on('error', reject);

    const left = MARGIN;
    const right = document.page.width - MARGIN;
    const width = right - left;

    // Header: crest, club name and the kind of document.
    const image = loadCrest();
    if (image) document.image(image, left, MARGIN, { fit: [64, 64] });
    const textLeft = image ? left + 80 : left;
    document.fillColor(INK).font('Helvetica-Bold').fontSize(18).text(CLUB_NAME, textLeft, MARGIN + 8, { width: right - textLeft });
    document.fillColor(MUTED).font('Helvetica').fontSize(11).text(receipt.kind, textLeft, document.y + 2);

    let y = MARGIN + 84;
    document.moveTo(left, y).lineTo(right, y).lineWidth(1).strokeColor(RULE).stroke();
    y += 18;

    document.fillColor(INK).font('Helvetica-Bold').fontSize(16).text(`Comprobante N.º ${number}`, left, y, { width });
    y = document.y + 10;

    if (receipt.annulment) {
      document.fillColor(ALERT).font('Helvetica-Bold').fontSize(22).text('ANULADO', left, y, { width });
      document.font('Helvetica').fontSize(11).text(`Motivo: ${receipt.annulment.reason}`, left, document.y + 2, { width });
      y = document.y + 12;
    }

    // Meta block: a label column and a value column.
    for (const [label, value] of receipt.meta) {
      document.fillColor(MUTED).font('Helvetica').fontSize(10).text(label, left, y, { width: 110 });
      document.fillColor(INK).font('Helvetica').fontSize(11).text(value, left + 120, y, { width: width - 120 });
      y = Math.max(y + 16, document.y + 4);
    }
    y += 10;

    // Lines table.
    const amountWidth = 110;
    document.fillColor(MUTED).font('Helvetica-Bold').fontSize(10).text('Concepto', left, y, { width: width - amountWidth });
    document.text('Importe', right - amountWidth, y, { width: amountWidth, align: 'right' });
    y = document.y + 4;
    document.moveTo(left, y).lineTo(right, y).lineWidth(0.75).strokeColor(RULE).stroke();
    y += 8;
    for (const line of receipt.lines) {
      document.fillColor(INK).font('Helvetica').fontSize(11).text(line.label, left, y, { width: width - amountWidth - 12 });
      const bottom = document.y;
      // A discount line reads "- $ 20.000".
      document.text(line.amount < 0 ? `- ${formatPesos(-line.amount)}` : formatPesos(line.amount), right - amountWidth, y, { width: amountWidth, align: 'right' });
      y = Math.max(bottom, document.y) + 6;
    }
    document.moveTo(left, y).lineTo(right, y).lineWidth(0.75).strokeColor(RULE).stroke();
    y += 10;
    document.fillColor(INK).font('Helvetica-Bold').fontSize(13).text('Total', left, y, { width: width - amountWidth });
    document.text(formatPesos(receipt.total), right - amountWidth, y, { width: amountWidth, align: 'right' });

    document.end();
  });
}
