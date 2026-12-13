import { formatReceiptNumber } from '../payments/receipt.format.js';
import { renderRentalReceiptPdf, type RenderOptions } from '../payments/receipt.pdf.js';
import type { RentalCharge, RentalTenant } from './rental.types.js';

/** Ports owned by the rental receipt; the rental services and the users repository satisfy them as they are. */
export interface RentalReceiptDeps {
  charges: { getById(id: string): Promise<RentalCharge> };
  /** Only the tax id is read from the tenant; a charge stores the name but not the tax id. */
  tenants: { listTenants(): Promise<RentalTenant[]> };
  users: { list(): ReadonlyArray<{ id: string; name: string }> | Promise<ReadonlyArray<{ id: string; name: string }>> };
}

export interface RentalReceiptPdf {
  /** For example `comprobante-alquiler-0012.pdf`. */
  filename: string;
  content: Buffer;
  receiptNumber: number;
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** `2026-11` as "noviembre 2026". */
export function monthLabel(period: string): string {
  return `${MONTHS[Number(period.slice(5, 7)) - 1]} ${period.slice(0, 4)}`;
}

/** Renders the PDF of a rental charge; an annulled one is rendered with its ANULADO mark. */
export function createRentalReceiptService({ charges, tenants, users }: RentalReceiptDeps) {
  return {
    async render(id: string, options: RenderOptions = {}): Promise<RentalReceiptPdf> {
      const charge = await charges.getById(id);
      const chargedBy = (await users.list()).find((user) => user.id === charge.createdBy)?.name;
      const taxId = (await tenants.listTenants()).find((tenant) => tenant.id === charge.tenantId)?.taxId;
      const content = await renderRentalReceiptPdf(
        {
          receiptNumber: charge.receiptNumber,
          date: charge.date,
          tenantName: charge.tenantName,
          ...(taxId ? { taxId } : {}),
          spaceName: charge.spaceName,
          period: monthLabel(charge.period),
          method: charge.method,
          amount: charge.amount,
          ...(charge.transferReference ? { transferReference: charge.transferReference } : {}),
          ...(charge.transferDate ? { transferDate: charge.transferDate } : {}),
          ...(chargedBy ? { chargedBy } : {}),
          ...(charge.annulment ? { annulment: { reason: charge.annulment.reason } } : {}),
        },
        options,
      );
      return { filename: `comprobante-alquiler-${formatReceiptNumber(charge.receiptNumber)}.pdf`, content, receiptNumber: charge.receiptNumber };
    },
  };
}

export type RentalReceiptService = ReturnType<typeof createRentalReceiptService>;
