import { ConflictError, ValidationError } from '../../shared/errors.js';
import type { Charge, ChargeConcept, ChargeInput, ChargeLine, ClubDate } from './charge.types.js';
import { benefitIn, coveredAmount, type BenefitConcept } from './fee-benefit.js';
import { classPriceOn, disciplineShare, nextPeriod, prorateMonthlyFee, resolveTariff, sameMonthlyFees, surchargeForDay } from './pricing.js';
import type { Money, Period } from './pricing.types.js';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** A guard against a typing mistake, not a club rule: one class a day of the longest month. */
export const MAX_CLASSES = 31;

interface ParsedDate {
  period: Period;
  day: number;
}

function fail(field: string, message: string): never {
  throw new ValidationError({ [field]: message });
}

/** Parses a real calendar date into its period and day; rejects impossible dates like 2026-02-30. */
function parseClubDate(value: ClubDate, field: string): ParsedDate {
  const match = DATE_PATTERN.exec(value);
  if (match) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day) {
      return { period: value.slice(0, 7), day };
    }
  }
  return fail(field, 'Must be a real calendar date formatted as YYYY-MM-DD');
}

function isAfter(a: ParsedDate, b: ParsedDate): boolean {
  // Parsed periods are validated YYYY-MM, which compare chronologically.
  return a.period > b.period || (a.period === b.period && a.day > b.day);
}

/** Rejects malformed concepts and duplicates the system must never charge twice in one payment. */
function assertConcepts(concepts: readonly ChargeConcept[], paymentPeriod: Period, isFirstTime: boolean, advancePeriod?: Period): void {
  if (concepts.length === 0) fail('concepts', 'At least one concept is required');
  const seen = new Set<string>();
  for (const concept of concepts) {
    let key: string;
    switch (concept.kind) {
      case 'enrollment':
        if (!isFirstTime) fail('concepts', 'Enrollment is only charged on a first-time registration');
        key = 'enrollment';
        break;
      case 'carnetReplacement':
        key = 'carnetReplacement';
        break;
      case 'socialFee':
      case 'activityFee': {
        if (!PERIOD_PATTERN.test(concept.period)) fail('period', 'Must be a period formatted as YYYY-MM');
        // YYYY-MM strings compare chronologically. Only the one month `advancePeriod` may be ahead of the payment.
        if (concept.period > paymentPeriod && concept.period !== advancePeriod) {
          fail('period', `${concept.period} is after the payment month`);
        }
        if (concept.kind === 'activityFee') {
          if (!concept.disciplineId) fail('disciplineId', 'An activity fee needs a discipline');
          key = `activityFee:${concept.period}:${concept.disciplineId}`;
        } else {
          key = `socialFee:${concept.period}`;
        }
        break;
      }
      case 'classPass':
        if (!isFirstTime) fail('concepts', 'Classes are only charged on a first-time registration');
        if (concept.period !== paymentPeriod) fail('period', 'Classes are only charged for the payment month');
        if (!concept.disciplineId) fail('disciplineId', 'A class needs a discipline');
        if (!Number.isInteger(concept.quantity) || concept.quantity < 1 || concept.quantity > MAX_CLASSES) {
          fail('quantity', `Must be a whole number of classes between 1 and ${MAX_CLASSES}`);
        }
        key = `classPass:${concept.disciplineId}`;
        break;
      default:
        return fail('concepts', 'Unknown concept');
    }
    if (seen.has(key)) fail('concepts', `Duplicate concept ${key}`);
    seen.add(key);
  }
  if (isFirstTime && !seen.has('enrollment')) {
    fail('concepts', 'A first-time registration must include the enrollment fee');
  }
  // The classes replace the month: charging both would collect the same days twice.
  const byClass = concepts.some((concept) => concept.kind === 'classPass');
  if (byClass && concepts.some((concept) => (concept.kind === 'socialFee' || concept.kind === 'activityFee') && concept.period === paymentPeriod)) {
    fail('concepts', 'Classes replace the fees of the month and cannot be charged with them');
  }
}

/**
 * Itemizes what a single payment collects. Pure: the caller decides which concepts are owed and
 * converts "now" to a club-local date. Paying one concept never settles another.
 *
 * Pricing: every line is priced at the tariff in force in the PAYMENT month, so an owed month is
 * charged its updated amount, not the tariff of the month it was owed (owner decision, 2026-11-26).
 *
 * Proration: a new member enrolling after the configured cutoff day pays the configured percentage of the
 * enrollment month's social fee AND of each of its activity fees ("media cuota", RN-05), because the month is
 * already half gone. The enrollment fee is never reduced, and no other month is.
 *
 * Surcharge: one line per activity, by the PAYMENT date's day, for any period (an overdue month adds
 * nothing for the missed month). A new member's enrollment month is never surcharged, because it had
 * no earlier due date (owner decision, 2026-10-25).
 *
 * Classes: a new member enrolling in the last days of the month may pay some classes instead of that month's fees
 * (owner decision, 2026-12-29). They are priced per class, never prorated and never surcharged, and the line keeps the
 * discipline's share as it was that day.
 *
 * Scholarship: the one in force in the month of each concept covers a part of it, after the proration, and may waive the
 * surcharge (owner decision, 2026-12-30). A fee covered in full is never surcharged: there is nothing to pay late.
 */
export function calculateCharge(input: ChargeInput): Charge {
  const payment = parseClubDate(input.paymentDate, 'paymentDate');
  const enrollment = input.registration ? parseClubDate(input.registration.enrollmentDate, 'enrollmentDate') : undefined;
  // A member cannot pay before enrolling. Compares the parsed values, not the raw input strings.
  if (enrollment && isAfter(enrollment, payment)) {
    fail('enrollmentDate', 'Must not be after the payment date');
  }
  // The next month is open for advance payment only when the caller allows it and its fees do not rise.
  const next = nextPeriod(payment.period);
  const advancePeriod = input.allowAdvance && sameMonthlyFees(input.tariffs, payment.period, next) ? next : undefined;
  assertConcepts(input.concepts, payment.period, enrollment !== undefined, advancePeriod);

  const paymentTariff = resolveTariff(input.tariffs, payment.period);
  const lines: ChargeLine[] = [];

  /**
   * The enrollment month of a new member is charged at the configured percentage of each monthly fee, the
   * social fee included; every other month is charged in full, so an owed or advanced month is never reduced.
   */
  const prorate = (fee: Money, period: Period): Money =>
    enrollment && enrollment.period === period
      ? prorateMonthlyFee(fee, input.prorationRule, { isNewMember: true, enrollmentDay: enrollment.day })
      : fee;

  /** What is left to pay of a concept once the scholarship of its month covered its part. */
  const afterBenefit = (kind: BenefitConcept, price: Money, period: Period): Pick<ChargeLine, 'amount' | 'covered' | 'scholarship'> => {
    const benefit = benefitIn(input.benefits, period);
    const covered = benefit ? coveredAmount(benefit.coverage[kind], price) : 0;
    return benefit && covered > 0 ? { amount: price - covered, covered, scholarship: benefit.name } : { amount: price };
  };

  for (const concept of input.concepts) {
    switch (concept.kind) {
      case 'enrollment':
        lines.push({ kind: 'enrollment', period: payment.period, ...afterBenefit('enrollment', paymentTariff.enrollment, payment.period) });
        break;
      case 'carnetReplacement':
        lines.push({ kind: 'carnetReplacement', period: payment.period, ...afterBenefit('carnetReplacement', paymentTariff.carnetReplacement, payment.period) });
        break;
      case 'socialFee': {
        const fee = paymentTariff.socialFee;
        const amount = prorate(fee, concept.period);
        lines.push({
          kind: 'socialFee',
          period: concept.period,
          ...afterBenefit('socialFee', amount, concept.period),
          prorated: amount !== fee,
        });
        break;
      }
      case 'classPass': {
        if (benefitIn(input.benefits, concept.period)) throw new ConflictError('Classes are not combined with a scholarship');
        const price = classPriceOn(input.tariffs, input.classPassRule, input.paymentDate);
        // Not a malformed request: the window closed or the price was removed after the screen offered it.
        if (price === undefined) throw new ConflictError('Enrolling by class is not offered today');
        const amount = price * concept.quantity;
        lines.push({
          kind: 'classPass',
          period: concept.period,
          disciplineId: concept.disciplineId,
          amount,
          quantity: concept.quantity,
          disciplineAmount: disciplineShare(amount, input.classPassRule),
        });
        break;
      }
      case 'activityFee': {
        const fee = paymentTariff.activityFee;
        // Only a new member's enrollment month is special: it may be prorated and is never surcharged.
        const enrollmentDay = enrollment?.period === concept.period ? enrollment.day : undefined;
        const amount = prorate(fee, concept.period);
        const net = afterBenefit('activityFee', amount, concept.period);
        const waived = net.covered !== undefined && (net.amount === 0 || !benefitIn(input.benefits, concept.period)!.surcharge);
        lines.push({
          kind: 'activityFee',
          period: concept.period,
          disciplineId: concept.disciplineId,
          ...net,
          prorated: amount !== fee,
        });
        // An advanced month has no due date yet, so it is never surcharged.
        const surcharge =
          !waived && enrollmentDay === undefined && concept.period <= payment.period ? surchargeForDay(input.surchargeTiers, payment.day) : 0;
        if (surcharge > 0) {
          lines.push({
            kind: 'activitySurcharge',
            period: concept.period,
            disciplineId: concept.disciplineId,
            amount: surcharge,
          });
        }
        break;
      }
    }
  }

  return { lines, total: lines.reduce((sum, line) => sum + line.amount, 0) };
}
