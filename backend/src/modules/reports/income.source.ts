import type { CampChargeSource } from '../camp/camp-charge.types.js';
import type { PaymentRepository } from '../payments/payment.repository.js';
import type { RentalSource } from '../rentals/rental.types.js';
import type { TrialClassSource } from '../trialclasses/trial-class.types.js';
import type { IncomeSource } from './report.types.js';

/** Income entries from the payment receipts: one per receipt line, flagged when the payment was annulled. */
export function createPaymentIncomeSource(payments: Pick<PaymentRepository, 'list'>): IncomeSource {
  return {
    async list() {
      return (await payments.list()).flatMap((payment) =>
        payment.lines.map((line) => ({
          receiptNumber: payment.receiptNumber,
          date: payment.paymentDate,
          method: payment.method,
          memberId: payment.memberId,
          concept: line.kind,
          period: line.period,
          ...(line.disciplineId ? { disciplineId: line.disciplineId } : {}),
          ...(line.kind === 'classPass' ? { quantity: line.quantity, disciplineAmount: line.disciplineAmount } : {}),
          amount: line.amount,
          annulled: payment.annulment !== undefined,
        })),
      );
    },
  };
}

/**
 * Income entries from the trial classes: one per record, on its club date, flagged when annulled. The payer is the
 * person's name, since there is no member; the DNI is never copied into a report.
 */
export function createTrialClassIncomeSource(trialClasses: TrialClassSource): IncomeSource {
  return {
    async list() {
      return (await trialClasses.list()).map((trial) => ({
        receiptNumber: trial.receiptNumber,
        date: trial.date,
        method: trial.method,
        concept: 'trialClass' as const,
        period: trial.date.slice(0, 7),
        disciplineId: trial.disciplineId,
        amount: trial.amount,
        annulled: trial.annulment !== undefined,
        payer: { fullName: `${trial.firstName} ${trial.lastName}` },
      }));
    },
  };
}

/**
 * Income entries from the rentals: one per charge, on the day it was recorded (so the Arqueo of that day expects it),
 * for the month that was rented, flagged when annulled. The payer is the tenant's name; the tax id and the bank
 * reference are never copied into a report. A rental belongs to no discipline, so no teacher settlement reads it.
 */
export function createRentalIncomeSource(rentals: RentalSource): IncomeSource {
  return {
    async list() {
      return (await rentals.list()).map((charge) => ({
        receiptNumber: charge.receiptNumber,
        date: charge.date,
        method: charge.method,
        concept: 'rental' as const,
        period: charge.period,
        amount: charge.amount,
        annulled: charge.annulment !== undefined,
        payer: { fullName: charge.tenantName },
      }));
    },
  };
}

/**
 * Income entries from the summer camp: one per charge, on the day it was recorded, for the month the camp starts,
 * flagged when annulled. The payer is the child's name; the DNI is never copied into a report. A camp charge belongs
 * to no discipline, so no teacher settlement reads it.
 */
export function createCampIncomeSource(charges: CampChargeSource): IncomeSource {
  return {
    async list() {
      return (await charges.list()).map((charge) => ({
        receiptNumber: charge.receiptNumber,
        date: charge.date,
        method: charge.method,
        concept: 'camp' as const,
        period: charge.startsOn.slice(0, 7),
        amount: charge.amount,
        annulled: charge.annulment !== undefined,
        payer: { fullName: charge.childName },
      }));
    },
  };
}

/** One income source out of several, in the order given. */
export function combineIncomeSources(...sources: IncomeSource[]): IncomeSource {
  return {
    async list() {
      return (await Promise.all(sources.map((source) => source.list()))).flat();
    },
  };
}
