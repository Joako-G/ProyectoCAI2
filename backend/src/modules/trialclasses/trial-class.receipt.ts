import { formatReceiptNumber } from '../payments/receipt.format.js';
import { renderTrialClassReceiptPdf, type RenderOptions } from '../payments/receipt.pdf.js';
import type { TrialClass } from './trial-class.types.js';

/** Ports owned by the trial class receipt; the trial class service and the users repository satisfy them as they are. */
export interface TrialClassReceiptDeps {
  trialClasses: { getById(id: string): Promise<TrialClass> };
  users: { list(): ReadonlyArray<{ id: string; name: string }> | Promise<ReadonlyArray<{ id: string; name: string }>> };
}

export interface TrialClassReceiptPdf {
  /** For example `comprobante-clase-de-prueba-0012.pdf`. */
  filename: string;
  content: Buffer;
  receiptNumber: number;
}

/** Renders the PDF of a trial class; an annulled one is rendered with its ANULADO mark. */
export function createTrialClassReceiptService({ trialClasses, users }: TrialClassReceiptDeps) {
  return {
    async render(id: string, options: RenderOptions = {}): Promise<TrialClassReceiptPdf> {
      const trialClass = await trialClasses.getById(id);
      const chargedBy = (await users.list()).find((user) => user.id === trialClass.createdBy)?.name;
      const content = await renderTrialClassReceiptPdf(
        {
          receiptNumber: trialClass.receiptNumber,
          date: trialClass.date,
          personName: `${trialClass.firstName} ${trialClass.lastName}`,
          dni: trialClass.dni,
          disciplineName: trialClass.disciplineName,
          teacherName: trialClass.teacherName,
          method: trialClass.method,
          amount: trialClass.amount,
          ...(chargedBy ? { chargedBy } : {}),
          ...(trialClass.annulment ? { annulment: { reason: trialClass.annulment.reason } } : {}),
        },
        options,
      );
      return { filename: `comprobante-clase-de-prueba-${formatReceiptNumber(trialClass.receiptNumber)}.pdf`, content, receiptNumber: trialClass.receiptNumber };
    },
  };
}

export type TrialClassReceiptService = ReturnType<typeof createTrialClassReceiptService>;
