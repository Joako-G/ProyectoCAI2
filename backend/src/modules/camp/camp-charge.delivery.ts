import { CLUB_NAME } from '../../shared/club.js';
import { ConflictError } from '../../shared/errors.js';
import { deriveWhatsappNumber } from '../notices/notice.number.js';
import type { NoticeSender } from '../notices/notice.types.js';
import { formatClubDate, formatPesos, formatReceiptNumber } from '../payments/receipt.format.js';
import type { CampCharge } from './camp-charge.types.js';
import type { CampEnrollment } from './camp-enrollment.types.js';

/** Ports owned by the delivery; the charge and enrollment services satisfy them as they are. */
export interface CampChargeDeliveryDeps {
  charges: { getById(id: string): Promise<CampCharge> };
  enrollments: { getById(id: string): Promise<CampEnrollment> };
  sender: NoticeSender;
}

export interface CampReceiptContact {
  relation: 'mother' | 'father';
  phone: string;
  /** Null when the phone gives no usable WhatsApp number. */
  link: string | null;
}

const TURNO_LABEL = { morning: 'Turno mañana', afternoon: 'Turno tarde' } as const;

/** The text that goes with the receipt, in the words of the welcome message. No medical data nor DNI belongs here. Pure. */
export function buildCampReceiptMessage(charge: CampCharge): string {
  return [
    `*${CLUB_NAME}*`,
    '',
    `Estimada familia de ${charge.childName}:`,
    'Registramos el pago de la colonia de vacaciones.',
    '',
    `*Comprobante N.º ${formatReceiptNumber(charge.receiptNumber)}* · ${formatClubDate(charge.date)}`,
    `• ${charge.modalityName} · ${TURNO_LABEL[charge.turno]}`,
    `• Del ${formatClubDate(charge.startsOn)} al ${formatClubDate(charge.endsOn)}`,
    `*Total: ${formatPesos(charge.amount)}*`,
    '',
    'Le enviamos el comprobante en PDF en un mensaje aparte.',
    'Ante cualquier consulta, puede responder este mensaje.',
    '',
    `_Secretaría · ${CLUB_NAME}_`,
  ].join('\n');
}

/** Prepares the message that sends a camp receipt to the parents. Nothing is sent here: a secretary opens the link. */
export function createCampChargeDeliveryService({ charges, enrollments, sender }: CampChargeDeliveryDeps) {
  return {
    async forCharge(id: string): Promise<{ contacts: CampReceiptContact[] }> {
      const charge = await charges.getById(id);
      if (charge.annulment) throw new ConflictError('The receipt of an annulled charge is not sent');
      const { motherPhone, fatherPhone } = await enrollments.getById(charge.enrollmentId);
      const message = buildCampReceiptMessage(charge);
      const contactOf = (relation: CampReceiptContact['relation'], phone: string | undefined): CampReceiptContact[] => {
        if (phone === undefined) return [];
        const number = deriveWhatsappNumber(phone);
        return [{ relation, phone, link: number ? sender.prepare({ number, message }).link : null }];
      };
      return { contacts: [...contactOf('mother', motherPhone), ...contactOf('father', fatherPhone)] };
    },
  };
}

export type CampChargeDeliveryService = ReturnType<typeof createCampChargeDeliveryService>;
