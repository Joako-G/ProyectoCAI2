import { formatReceiptNumber } from '../payments/receipt.format.js';
import { renderCampReceiptPdf, type RenderOptions } from '../payments/receipt.pdf.js';
import type { CampCharge } from './camp-charge.types.js';

/** Ports owned by the camp receipt; the charge service and the users repository satisfy them as they are. */
export interface CampChargeReceiptDeps {
  charges: { getById(id: string): Promise<CampCharge> };
  users: { list(): ReadonlyArray<{ id: string; name: string }> | Promise<ReadonlyArray<{ id: string; name: string }>> };
}

export interface CampChargeReceiptPdf {
  /** For example `comprobante-colonia-0012.pdf`. */
  filename: string;
  content: Buffer;
  receiptNumber: number;
}

/** Renders the PDF of a camp charge from the charge alone, so no medical or family data can reach it. */
export function createCampChargeReceiptService({ charges, users }: CampChargeReceiptDeps) {
  return {
    async render(id: string, options: RenderOptions = {}): Promise<CampChargeReceiptPdf> {
      const charge = await charges.getById(id);
      const chargedBy = (await users.list()).find((user) => user.id === charge.createdBy)?.name;
      const content = await renderCampReceiptPdf(
        {
          receiptNumber: charge.receiptNumber,
          date: charge.date,
          childName: charge.childName,
          dni: charge.dni,
          modality: charge.modalityName,
          turno: charge.turno,
          startsOn: charge.startsOn,
          endsOn: charge.endsOn,
          listPrice: charge.listPrice,
          ...(charge.discountName !== undefined && { discount: { name: charge.discountName, amount: charge.discountAmount } }),
          amount: charge.amount,
          method: charge.method,
          ...(chargedBy ? { chargedBy } : {}),
          ...(charge.annulment ? { annulment: { reason: charge.annulment.reason } } : {}),
        },
        options,
      );
      return { filename: `comprobante-colonia-${formatReceiptNumber(charge.receiptNumber)}.pdf`, content, receiptNumber: charge.receiptNumber };
    },
  };
}

export type CampChargeReceiptService = ReturnType<typeof createCampChargeReceiptService>;
